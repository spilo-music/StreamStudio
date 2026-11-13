#include "StreamStudio/Scenes/SourceManager.hpp"

#include <cmath>

namespace StreamStudio {

SourceManager::SourceManager(IObsGateway& gateway, const ISourcePropertyService& properties)
    : gateway_(gateway), properties_(properties) {}

Status SourceManager::Add(const std::string& sceneName, const std::string& sourceName,
                          const std::string& kind) {
    if (sceneName.empty() || sourceName.empty() || kind.empty()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "scene, source and kind must not be empty");
    }
    const auto defaults = properties_.DefaultsFor(kind);
    if (!defaults) {
        return std::unexpected(defaults.error());
    }
    if (auto status = gateway_.AddSource(sceneName, sourceName, kind); !status) {
        return status;
    }
    if (auto status = gateway_.UpdateSourceSettings(sceneName, sourceName, *defaults); !status) {
        static_cast<void>(gateway_.RemoveSource(sceneName, sourceName));
        return status;
    }
    return {};
}

Status SourceManager::Remove(const std::string& sceneName, const std::string& sourceName) {
    if (sceneName.empty() || sourceName.empty()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "scene and source must not be empty");
    }
    return gateway_.RemoveSource(sceneName, sourceName);
}

Status SourceManager::Rename(const std::string& sceneName, const std::string& sourceName,
                             const std::string& newName) {
    if (sceneName.empty() || sourceName.empty() || newName.empty()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "scene, source and new name must not be empty");
    }
    return gateway_.RenameSource(sceneName, sourceName, newName);
}

Result<std::vector<Protocol::SourceInfo>> SourceManager::List(const std::string& sceneName) const {
    if (sceneName.empty()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "scene must not be empty");
    }
    return gateway_.ListSources(sceneName);
}

Status SourceManager::SetFlags(const std::string& sceneName, const std::string& sourceName, bool visible,
                               bool locked) {
    if (sceneName.empty() || sourceName.empty()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "scene and source must not be empty");
    }
    return gateway_.SetSourceFlags(sceneName, sourceName, visible, locked);
}

Status SourceManager::SetOrder(const std::string& sceneName, const std::vector<std::string>& topFirst) {
    if (sceneName.empty()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "scene must not be empty");
    }
    return gateway_.ReorderSources(sceneName, topFirst);
}

Result<Protocol::SourceGetLayoutResponse> SourceManager::Layout(const std::string& sceneName) const {
    if (sceneName.empty()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "scene must not be empty");
    }
    return gateway_.GetSceneLayout(sceneName);
}

Status SourceManager::SetGeometry(const std::string& sceneName, const std::string& sourceName, double x, double y,
                                  double width, double height) {
    if (sceneName.empty() || sourceName.empty()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "scene and source must not be empty");
    }
    if (!(width >= 1.0) || !(height >= 1.0) || width > 100000.0 || height > 100000.0 || !(std::abs(x) <= 100000.0) ||
        !(std::abs(y) <= 100000.0)) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "geometry is out of range");
    }
    return gateway_.SetSourceGeometry(sceneName, sourceName, x, y, width, height);
}

}
