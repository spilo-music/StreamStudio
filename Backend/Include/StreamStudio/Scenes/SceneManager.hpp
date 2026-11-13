#pragma once

#include "StreamStudio/Audio/SceneAudioProfiles.hpp"
#include "StreamStudio/Core/IEventSink.hpp"
#include "StreamStudio/Obs/IObsGateway.hpp"
#include "StreamStudio/Scenes/ISceneManager.hpp"

namespace StreamStudio {

class SceneManager final : public ISceneManager {
public:
    SceneManager(IObsGateway& gateway, IEventSink& events, SceneAudioProfiles* profiles = nullptr);

    Status Create(const std::string& name) override;
    Status Remove(const std::string& name) override;
    Status Activate(const std::string& name) override;
    Status Rename(const std::string& name, const std::string& newName) override;
    std::vector<Protocol::SceneInfo> List() const override;
    Status SetOrder(const std::vector<std::string>& topFirst) override;
    Status SetTransition(const std::string& kind, int durationMs) override;
    Protocol::SceneGetTransitionResponse GetTransition() const override;

private:
    Status Validated(const std::string& name) const;
    Status PublishAfter(Status status);

    IObsGateway& gateway_;
    IEventSink& events_;
    SceneAudioProfiles* profiles_;
};

}
