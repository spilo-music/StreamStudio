#ifdef STREAMSTUDIO_WITH_LIBOBS

#include "StreamStudio/Obs/SharedTexturePreview.hpp"

#include <windows.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <wrl/client.h>

#include <graphics/graphics.h>
#include <obs.h>

namespace StreamStudio {

namespace {

constexpr int RingSize = 4;

DXGI_FORMAT SharedFormat(DXGI_FORMAT source) {
    switch (source) {
        case DXGI_FORMAT_R8G8B8A8_TYPELESS:
        case DXGI_FORMAT_R8G8B8A8_UNORM_SRGB:
            return DXGI_FORMAT_R8G8B8A8_UNORM;
        case DXGI_FORMAT_B8G8R8A8_TYPELESS:
        case DXGI_FORMAT_B8G8R8A8_UNORM_SRGB:
            return DXGI_FORMAT_B8G8R8A8_UNORM;
        default:
            return source;
    }
}

const char* PixelFormatName(DXGI_FORMAT format) {
    switch (format) {
        case DXGI_FORMAT_R8G8B8A8_UNORM:
            return "rgba";
        case DXGI_FORMAT_B8G8R8A8_UNORM:
            return "bgra";
        case DXGI_FORMAT_R16G16B16A16_FLOAT:
            return "rgbaf16";
        default:
            return "";
    }
}

}

struct SharedTexturePreview::Resources {
    Microsoft::WRL::ComPtr<ID3D11Device> device;
    Microsoft::WRL::ComPtr<ID3D11DeviceContext> context;
    Microsoft::WRL::ComPtr<ID3D11Texture2D> textures[RingSize];
    HANDLE localHandles[RingSize]{};
    HANDLE targetProcess{nullptr};
    HANDLE remoteHandles[RingSize]{};
};

SharedTexturePreview::~SharedTexturePreview() {
    Stop();
}

bool SharedTexturePreview::IsActive() const {
    return active_.load();
}

Result<SharedPreviewInfo> SharedTexturePreview::Start(unsigned long targetProcessId, SharedFrameHandler handler) {
    Stop();
    if (targetProcessId == 0) {
        return Fail(Protocol::ErrorCode::InvalidState, "the shared preview needs a parent process");
    }
    auto resources = std::make_unique<Resources>();
    resources->targetProcess = OpenProcess(PROCESS_DUP_HANDLE, FALSE, targetProcessId);
    if (resources->targetProcess == nullptr) {
        return Fail(Protocol::ErrorCode::ObsFailure, "the parent process could not be opened");
    }

    SharedPreviewInfo info;
    std::string failure;
    obs_enter_graphics();
    do {
        gs_texture_t* main = obs_get_main_texture();
        if (main == nullptr) {
            failure = "the canvas has not been rendered yet";
            break;
        }
        auto* source = static_cast<ID3D11Texture2D*>(gs_texture_get_obj(main));
        auto* device = static_cast<ID3D11Device*>(gs_get_device_obj());
        if (source == nullptr || device == nullptr) {
            failure = "the graphics device is not Direct3D 11";
            break;
        }
        resources->device = device;
        device->GetImmediateContext(resources->context.GetAddressOf());

        D3D11_TEXTURE2D_DESC description{};
        source->GetDesc(&description);
        description.Format = SharedFormat(description.Format);
        description.BindFlags = D3D11_BIND_SHADER_RESOURCE;
        description.MiscFlags = D3D11_RESOURCE_MISC_SHARED_NTHANDLE | D3D11_RESOURCE_MISC_SHARED;
        description.Usage = D3D11_USAGE_DEFAULT;
        description.CPUAccessFlags = 0;
        description.MipLevels = 1;
        description.ArraySize = 1;
        description.SampleDesc.Count = 1;
        description.SampleDesc.Quality = 0;
        const char* name = PixelFormatName(description.Format);
        if (name[0] == '\0') {
            failure = "the canvas format cannot be shared";
            break;
        }
        info.width = static_cast<int>(description.Width);
        info.height = static_cast<int>(description.Height);
        info.pixelFormat = name;

        for (int index = 0; index < RingSize && failure.empty(); ++index) {
            if (FAILED(device->CreateTexture2D(&description, nullptr, resources->textures[index].GetAddressOf()))) {
                failure = "a shared texture could not be created";
                break;
            }
            Microsoft::WRL::ComPtr<IDXGIResource1> resource;
            if (FAILED(resources->textures[index].As(&resource)) ||
                FAILED(resource->CreateSharedHandle(nullptr, DXGI_SHARED_RESOURCE_READ | DXGI_SHARED_RESOURCE_WRITE,
                                                    nullptr, &resources->localHandles[index]))) {
                failure = "a shared handle could not be created";
                break;
            }
            if (!DuplicateHandle(GetCurrentProcess(), resources->localHandles[index], resources->targetProcess,
                                 &resources->remoteHandles[index], 0, FALSE, DUPLICATE_SAME_ACCESS)) {
                failure = "the handle could not be shared with the parent process";
                break;
            }
            info.handles.push_back(static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(resources->remoteHandles[index])));
        }
    } while (false);
    obs_leave_graphics();

    if (!failure.empty()) {
        for (int index = 0; index < RingSize; ++index) {
            if (resources->remoteHandles[index] != nullptr) {
                DuplicateHandle(resources->targetProcess, resources->remoteHandles[index], nullptr, nullptr, 0, FALSE,
                                DUPLICATE_CLOSE_SOURCE);
            }
            if (resources->localHandles[index] != nullptr) {
                CloseHandle(resources->localHandles[index]);
            }
        }
        CloseHandle(resources->targetProcess);
        return Fail(Protocol::ErrorCode::ObsFailure, failure);
    }

    {
        std::lock_guard lock(mutex_);
        resources_ = resources.release();
        handler_ = std::move(handler);
        next_ = 0;
        sequence_ = 0;
    }
    active_ = true;
    obs_add_main_rendered_callback(&SharedTexturePreview::Rendered, this);
    return info;
}

void SharedTexturePreview::Stop() {
    if (!active_.exchange(false)) {
        return;
    }
    obs_remove_main_rendered_callback(&SharedTexturePreview::Rendered, this);
    Resources* resources = nullptr;
    {
        std::lock_guard lock(mutex_);
        resources = resources_;
        resources_ = nullptr;
        handler_ = nullptr;
    }
    if (resources == nullptr) {
        return;
    }
    obs_enter_graphics();
    for (int index = 0; index < RingSize; ++index) {
        resources->textures[index].Reset();
    }
    resources->context.Reset();
    resources->device.Reset();
    obs_leave_graphics();
    for (int index = 0; index < RingSize; ++index) {
        if (resources->remoteHandles[index] != nullptr && resources->targetProcess != nullptr) {
            DuplicateHandle(resources->targetProcess, resources->remoteHandles[index], nullptr, nullptr, 0, FALSE,
                            DUPLICATE_CLOSE_SOURCE);
        }
        if (resources->localHandles[index] != nullptr) {
            CloseHandle(resources->localHandles[index]);
        }
    }
    if (resources->targetProcess != nullptr) {
        CloseHandle(resources->targetProcess);
    }
    delete resources;
}

void SharedTexturePreview::Rendered(void* parameter) {
    static_cast<SharedTexturePreview*>(parameter)->CopyFrame();
}

void SharedTexturePreview::CopyFrame() {
    if (!active_.load()) {
        return;
    }
    SharedFrameHandler handler;
    int slot = 0;
    {
        std::lock_guard lock(mutex_);
        if (resources_ == nullptr) {
            return;
        }
        gs_texture_t* main = obs_get_main_texture();
        if (main == nullptr) {
            return;
        }
        auto* source = static_cast<ID3D11Texture2D*>(gs_texture_get_obj(main));
        if (source == nullptr) {
            return;
        }
        slot = next_;
        next_ = (next_ + 1) % RingSize;
        resources_->context->CopyResource(resources_->textures[slot].Get(), source);
        resources_->context->Flush();
        handler = handler_;
    }
    if (handler) {
        handler(slot, ++sequence_);
    }
}

}

#endif
