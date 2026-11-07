#include "StreamStudio/Audio/WindowsAudioDeviceEnumerator.hpp"

#include <windows.h>

#include <mmdeviceapi.h>

#include <string>

namespace StreamStudio {

namespace {

const PROPERTYKEY FriendlyNameKey = {
    {0xa45c254e, 0xdf1c, 0x4efd, {0x80, 0x20, 0x67, 0xd1, 0x46, 0xa8, 0x50, 0xe0}}, 14};

const PROPERTYKEY FormFactorKey = {
    {0x1da5d803, 0xd492, 0x4edd, {0x8c, 0x23, 0xe0, 0xc0, 0xff, 0xee, 0x7f, 0x0e}}, 0};

constexpr ULONG DigitalAudioDisplayDevice = 8;
constexpr ULONG UnknownFormFactor = 9;

class ComScope {
public:
    ComScope() : result_(CoInitializeEx(nullptr, COINIT_MULTITHREADED)) {}

    ~ComScope() {
        if (SUCCEEDED(result_)) {
            CoUninitialize();
        }
    }

    ComScope(const ComScope&) = delete;
    ComScope& operator=(const ComScope&) = delete;

    bool Usable() const {
        return SUCCEEDED(result_) || result_ == RPC_E_CHANGED_MODE;
    }

private:
    HRESULT result_;
};

template <typename T>
class ComPointer {
public:
    ComPointer() = default;

    ~ComPointer() {
        if (pointer_ != nullptr) {
            pointer_->Release();
        }
    }

    ComPointer(const ComPointer&) = delete;
    ComPointer& operator=(const ComPointer&) = delete;

    T** Out() {
        return &pointer_;
    }

    T* operator->() const {
        return pointer_;
    }

    explicit operator bool() const {
        return pointer_ != nullptr;
    }

private:
    T* pointer_{nullptr};
};

std::string ToUtf8(const wchar_t* text) {
    if (text == nullptr) {
        return {};
    }
    const int length = WideCharToMultiByte(CP_UTF8, 0, text, -1, nullptr, 0, nullptr, nullptr);
    if (length <= 1) {
        return {};
    }
    std::string result(static_cast<std::size_t>(length - 1), '\0');
    WideCharToMultiByte(CP_UTF8, 0, text, -1, result.data(), length, nullptr, nullptr);
    return result;
}

void CollectEndpoints(IMMDeviceEnumerator& enumerator, EDataFlow flow, Protocol::AudioDeviceKind kind,
                      std::vector<Protocol::AudioDeviceInfo>& destination) {
    ComPointer<IMMDeviceCollection> collection;
    if (FAILED(enumerator.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE, collection.Out()))) {
        return;
    }
    UINT count = 0;
    if (FAILED(collection->GetCount(&count))) {
        return;
    }
    for (UINT index = 0; index < count; ++index) {
        ComPointer<IMMDevice> device;
        if (FAILED(collection->Item(index, device.Out()))) {
            continue;
        }
        LPWSTR identifier = nullptr;
        if (FAILED(device->GetId(&identifier))) {
            continue;
        }
        const std::string id = ToUtf8(identifier);
        CoTaskMemFree(identifier);

        std::string name = id;
        bool isMonitor = false;
        ComPointer<IPropertyStore> store;
        if (SUCCEEDED(device->OpenPropertyStore(STGM_READ, store.Out()))) {
            PROPVARIANT value;
            PropVariantInit(&value);
            if (SUCCEEDED(store->GetValue(FriendlyNameKey, &value)) && value.vt == VT_LPWSTR) {
                name = ToUtf8(value.pwszVal);
            }
            PropVariantClear(&value);
            PROPVARIANT formFactor;
            PropVariantInit(&formFactor);
            if (SUCCEEDED(store->GetValue(FormFactorKey, &formFactor)) && formFactor.vt == VT_UI4) {
                isMonitor = formFactor.ulVal == DigitalAudioDisplayDevice || formFactor.ulVal == UnknownFormFactor;
            }
            PropVariantClear(&formFactor);
        }
        destination.push_back(Protocol::AudioDeviceInfo{id, name, kind, isMonitor});
    }
}

}

std::string WindowsAudioDeviceEnumerator::DefaultName(Protocol::AudioDeviceKind kind) const {
    const ComScope com;
    if (!com.Usable()) {
        return {};
    }
    ComPointer<IMMDeviceEnumerator> enumerator;
    if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, __uuidof(IMMDeviceEnumerator),
                                reinterpret_cast<void**>(enumerator.Out()))) ||
        !enumerator) {
        return {};
    }
    ComPointer<IMMDevice> device;
    const EDataFlow flow = kind == Protocol::AudioDeviceKind::Input ? eCapture : eRender;
    if (FAILED(enumerator->GetDefaultAudioEndpoint(flow, eConsole, device.Out())) || !device) {
        return {};
    }
    ComPointer<IPropertyStore> store;
    if (FAILED(device->OpenPropertyStore(STGM_READ, store.Out()))) {
        return {};
    }
    std::string name;
    PROPVARIANT value;
    PropVariantInit(&value);
    if (SUCCEEDED(store->GetValue(FriendlyNameKey, &value)) && value.vt == VT_LPWSTR) {
        name = ToUtf8(value.pwszVal);
    }
    PropVariantClear(&value);
    return name;
}

Result<std::vector<Protocol::AudioDeviceInfo>> WindowsAudioDeviceEnumerator::Enumerate() const {
    const ComScope com;
    if (!com.Usable()) {
        return Fail(Protocol::ErrorCode::Internal, "COM initialisation failed");
    }
    ComPointer<IMMDeviceEnumerator> enumerator;
    const HRESULT created = CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
                                             __uuidof(IMMDeviceEnumerator),
                                             reinterpret_cast<void**>(enumerator.Out()));
    if (FAILED(created) || !enumerator) {
        return Fail(Protocol::ErrorCode::Internal, "audio device enumerator unavailable");
    }
    std::vector<Protocol::AudioDeviceInfo> devices;
    CollectEndpoints(*enumerator.operator->(), eCapture, Protocol::AudioDeviceKind::Input, devices);
    CollectEndpoints(*enumerator.operator->(), eRender, Protocol::AudioDeviceKind::Output, devices);
    return devices;
}

}
