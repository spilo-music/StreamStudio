#include "StreamStudio/Ipc/Handlers/AudioCommandHandler.hpp"

#include "StreamStudio/Ipc/ProtocolCodec.hpp"

namespace StreamStudio {

AudioCommandHandler::AudioCommandHandler(IAudioMixerService& mixer) : mixer_(mixer) {}

std::vector<std::string_view> AudioCommandHandler::Commands() const {
    return {Protocol::CommandNames::AudioList, Protocol::CommandNames::AudioSetVolume,
            Protocol::CommandNames::AudioSetMuted, Protocol::CommandNames::AudioListDevices,
            Protocol::CommandNames::AudioSetDevice, Protocol::CommandNames::AudioSetMonitoring,
            Protocol::CommandNames::AudioSetSyncOffset, Protocol::CommandNames::AudioGetFilters,
            Protocol::CommandNames::AudioSetFilter};
}

Result<nlohmann::json> AudioCommandHandler::Handle(std::string_view command, const nlohmann::json& payload) {
    if (command == Protocol::CommandNames::AudioList) {
        return nlohmann::json(Protocol::AudioListResponse{mixer_.List()});
    }
    if (command == Protocol::CommandNames::AudioListDevices) {
        auto devices = mixer_.ListDevices();
        if (!devices) {
            return std::unexpected(devices.error());
        }
        return nlohmann::json(Protocol::AudioListDevicesResponse{std::move(*devices)});
    }
    if (command == Protocol::CommandNames::AudioSetDevice) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::AudioSetDeviceRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        return FromStatus(mixer_.SetDevice(request->name, request->deviceId));
    }
    if (command == Protocol::CommandNames::AudioSetVolume) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::AudioSetVolumeRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        return FromStatus(mixer_.SetVolume(request->name, request->volume));
    }
    if (command == Protocol::CommandNames::AudioSetMonitoring) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::AudioSetMonitoringRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        return FromStatus(mixer_.SetMonitoring(request->name, request->enabled));
    }
    if (command == Protocol::CommandNames::AudioGetFilters) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::AudioGetFiltersRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        auto filters = mixer_.ListFilters(request->name);
        if (!filters) {
            return std::unexpected(filters.error());
        }
        return nlohmann::json(Protocol::AudioGetFiltersResponse{std::move(*filters)});
    }
    if (command == Protocol::CommandNames::AudioSetFilter) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::AudioSetFilterRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        return FromStatus(mixer_.SetFilter(request->name, request->kind, request->enabled, request->values));
    }
    if (command == Protocol::CommandNames::AudioSetSyncOffset) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::AudioSetSyncOffsetRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        return FromStatus(mixer_.SetSyncOffset(request->name, request->offsetMs));
    }
    const auto request = ProtocolCodec::ParsePayload<Protocol::AudioSetMutedRequest>(payload);
    if (!request) {
        return std::unexpected(request.error());
    }
    return FromStatus(mixer_.SetMuted(request->name, request->muted));
}

}
