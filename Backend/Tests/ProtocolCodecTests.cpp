#include <gtest/gtest.h>

#include "StreamStudio/Ipc/ProtocolCodec.hpp"

using namespace StreamStudio;

TEST(ProtocolCodecTests, ParsesValidRequest) {
    const auto request =
        ProtocolCodec::ParseRequest(R"({"version":1,"id":"a1","type":"request","command":"Scene.List","payload":{}})");
    ASSERT_TRUE(request.has_value());
    EXPECT_EQ(request->id, "a1");
    EXPECT_EQ(request->command, "Scene.List");
}

TEST(ProtocolCodecTests, DefaultsMissingPayloadToEmptyObject) {
    const auto request =
        ProtocolCodec::ParseRequest(R"({"version":1,"id":"a1","type":"request","command":"Stream.Stop"})");
    ASSERT_TRUE(request.has_value());
    EXPECT_TRUE(request->payload.is_object());
}

TEST(ProtocolCodecTests, RejectsMalformedJson) {
    const auto request = ProtocolCodec::ParseRequest("{not json");
    ASSERT_FALSE(request.has_value());
    EXPECT_EQ(request.error().code, Protocol::ErrorCode::InvalidMessage);
}

TEST(ProtocolCodecTests, RejectsWrongProtocolVersion) {
    const auto request =
        ProtocolCodec::ParseRequest(R"({"version":99,"id":"a1","type":"request","command":"Scene.List"})");
    ASSERT_FALSE(request.has_value());
    EXPECT_EQ(request.error().code, Protocol::ErrorCode::InvalidMessage);
}

TEST(ProtocolCodecTests, RejectsNonRequestType) {
    const auto request =
        ProtocolCodec::ParseRequest(R"({"version":1,"id":"a1","type":"event","command":"Scene.List"})");
    ASSERT_FALSE(request.has_value());
}

TEST(ProtocolCodecTests, RejectsMissingIdentifier) {
    const auto request = ProtocolCodec::ParseRequest(R"({"version":1,"type":"request","command":"Scene.List"})");
    ASSERT_FALSE(request.has_value());
}

TEST(ProtocolCodecTests, SerializesSuccessResponse) {
    const auto document = nlohmann::json::parse(ProtocolCodec::SerializeSuccess("id-1", {{"value", 3}}));
    EXPECT_EQ(document["id"], "id-1");
    EXPECT_EQ(document["type"], "response");
    EXPECT_TRUE(document["ok"].get<bool>());
    EXPECT_EQ(document["payload"]["value"], 3);
}

TEST(ProtocolCodecTests, SerializesFailureResponseWithErrorCodeName) {
    const auto document = nlohmann::json::parse(
        ProtocolCodec::SerializeFailure("id-2", Error{Protocol::ErrorCode::NotFound, "missing"}));
    EXPECT_FALSE(document["ok"].get<bool>());
    EXPECT_EQ(document["error"]["code"], "NotFound");
    EXPECT_EQ(document["error"]["message"], "missing");
}

TEST(ProtocolCodecTests, SerializesEvent) {
    const auto document = nlohmann::json::parse(ProtocolCodec::SerializeEvent(
        Protocol::EventNames::StreamStateChanged,
        Protocol::StreamStateChanged{Protocol::StreamState::Live, "ok"}));
    EXPECT_EQ(document["type"], "event");
    EXPECT_EQ(document["event"], "Stream.StateChanged");
    EXPECT_EQ(document["payload"]["state"], "Live");
}

TEST(ProtocolCodecTests, ParsePayloadRejectsMissingFields) {
    const auto parsed = ProtocolCodec::ParsePayload<Protocol::StreamStartRequest>(nlohmann::json::object());
    ASSERT_FALSE(parsed.has_value());
    EXPECT_EQ(parsed.error().code, Protocol::ErrorCode::InvalidPayload);
}

TEST(ProtocolCodecTests, ParsePayloadRejectsUnknownEnumValue) {
    const auto parsed = ProtocolCodec::ParsePayload<Protocol::StreamStartRequest>(
        nlohmann::json{{"protocol", "Ftp"}, {"url", "x"}, {"key", "y"}, {"bitrateKbps", 1000}});
    ASSERT_FALSE(parsed.has_value());
}

TEST(ProtocolCodecTests, ParsePayloadAcceptsValidRequest) {
    const auto parsed = ProtocolCodec::ParsePayload<Protocol::StreamStartRequest>(
        nlohmann::json{{"protocol", "Srt"}, {"url", "srt://host:1"}, {"key", "k"}, {"bitrateKbps", 4500}});
    ASSERT_TRUE(parsed.has_value());
    EXPECT_EQ(parsed->protocol, Protocol::StreamProtocol::Srt);
    EXPECT_EQ(parsed->bitrateKbps, 4500);
}
