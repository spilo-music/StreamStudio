#include "StreamStudio/Scenes/SceneManager.hpp"

#include "StreamStudio/Scenes/CollectionLimits.hpp"

namespace StreamStudio {

SceneManager::SceneManager(IObsGateway& gateway, IEventSink& events, SceneAudioProfiles* profiles)
    : gateway_(gateway), events_(events), profiles_(profiles) {}

Status SceneManager::Validated(const std::string& name) const {
    if (name.empty()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "scene name must not be empty");
    }
    if (name.size() > MaximumNameBytes) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "scene name is too long");
    }
    return {};
}

Status SceneManager::PublishAfter(Status status) {
    if (status) {
        events_.Publish(Protocol::EventNames::SceneListChanged,
                        Protocol::SceneListChanged{gateway_.ListScenes()});
    }
    return status;
}

Status SceneManager::Create(const std::string& name) {
    if (auto status = Validated(name); !status) {
        return status;
    }
    if (gateway_.ListScenes().size() >= MaximumScenes) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "too many scenes already exist");
    }
    auto status = gateway_.CreateScene(name);
    if (status && profiles_ != nullptr) {
        profiles_->Created(name);
    }
    return PublishAfter(std::move(status));
}

Status SceneManager::Remove(const std::string& name) {
    if (auto status = Validated(name); !status) {
        return status;
    }
    auto status = gateway_.RemoveScene(name);
    if (status && profiles_ != nullptr) {
        profiles_->Removed(name);
    }
    return PublishAfter(std::move(status));
}

Status SceneManager::Rename(const std::string& name, const std::string& newName) {
    if (auto status = Validated(name); !status) {
        return status;
    }
    if (auto status = Validated(newName); !status) {
        return status;
    }
    auto status = gateway_.RenameScene(name, newName);
    if (status && name != newName && profiles_ != nullptr) {
        profiles_->Renamed(name, newName);
    }
    return PublishAfter(std::move(status));
}

Status SceneManager::SetOrder(const std::vector<std::string>& topFirst) {
    return PublishAfter(gateway_.ReorderScenes(topFirst));
}

Status SceneManager::Activate(const std::string& name) {
    if (auto status = Validated(name); !status) {
        return status;
    }
    auto status = gateway_.ActivateScene(name);
    if (status && profiles_ != nullptr) {
        profiles_->Activated(name);
    }
    return PublishAfter(std::move(status));
}

std::vector<Protocol::SceneInfo> SceneManager::List() const {
    return gateway_.ListScenes();
}


Status SceneManager::SetTransition(const std::string& kind, int durationMs) {
    if (kind != "cut" && kind != "fade" && kind != "slide" && kind != "swipe") {
        return Fail(Protocol::ErrorCode::InvalidPayload, "unknown transition: " + kind);
    }
    if (durationMs < 50 || durationMs > 5000) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "the transition length must be between 50 and 5000 ms");
    }
    return gateway_.SetTransition(kind, durationMs);
}

Protocol::SceneGetTransitionResponse SceneManager::GetTransition() const {
    return gateway_.GetTransition();
}

}
