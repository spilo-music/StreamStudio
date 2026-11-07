#pragma once

#include "StreamStudio/Audio/IAudioDeviceEnumerator.hpp"
#include "StreamStudio/Obs/IObsGateway.hpp"
#include "StreamStudio/Sources/ISourceChoiceProvider.hpp"
#include "StreamStudio/Sources/ISourcePropertyService.hpp"
#include "StreamStudio/Sources/SourcePropertyCatalog.hpp"

namespace StreamStudio {

class SourcePropertyService final : public ISourcePropertyService {
public:
    SourcePropertyService(IObsGateway& gateway, const ISourceChoiceProvider& choices,
                          const IAudioDeviceEnumerator& audioDevices);

    Result<nlohmann::json> DefaultsFor(const std::string& kind) const override;
    Result<Protocol::SourceGetPropertiesResponse> Describe(const std::string& sceneName,
                                                           const std::string& sourceName) const override;
    Result<Protocol::SourceSetPropertiesResponse> Apply(const std::string& sceneName,
                                                        const std::string& sourceName,
                                                        const nlohmann::json& values) override;

private:
    struct ResolvedDefinitions {
        std::vector<Protocol::PropertyDefinition> definitions;
        bool native{false};
    };

    SourceChoices CollectChoices() const;
    Result<std::string> KindOf(const std::string& sceneName, const std::string& sourceName) const;
    Result<ResolvedDefinitions> Resolve(const std::string& kind, const std::string& sceneName,
                                        const std::string& sourceName) const;
    Result<nlohmann::json> CurrentValues(const ResolvedDefinitions& resolved, const std::string& sceneName,
                                         const std::string& sourceName) const;
    static nlohmann::json SmartDefaults(const std::vector<Protocol::PropertyDefinition>& definitions);

    IObsGateway& gateway_;
    const ISourceChoiceProvider& choices_;
    const IAudioDeviceEnumerator& audioDevices_;
    SourcePropertyCatalog catalog_;
};

}
