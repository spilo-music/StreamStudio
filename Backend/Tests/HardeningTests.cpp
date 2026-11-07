#include <gtest/gtest.h>

#include <stdexcept>

#include "StreamStudio/Ipc/CommandDispatcher.hpp"
#include "StreamStudio/Ipc/ICommandHandler.hpp"
#include "StreamStudio/Ipc/ProtocolCodec.hpp"

using namespace StreamStudio;
using nlohmann::json;

namespace {

class ThrowingHandler final : public ICommandHandler {
public:
    std::vector<std::string_view> Commands() const override {
        return {"Test.Throw", "Test.BadText"};
    }

    Result<json> Handle(std::string_view command, const json&) override {
        if (command == "Test.Throw") {
            throw std::runtime_error("handler exploded");
        }
        return json{{"label", std::string("Monitor \xE1ltal\xE1nos")}};
    }
};

}

TEST(HardeningTests, InvalidUtf8InAPayloadDoesNotThrow) {
    const std::string message =
        ProtocolCodec::SerializeSuccess("id", json{{"label", std::string("bad \xE1 byte")}});
    const json parsed = json::parse(message);
    EXPECT_TRUE(parsed["ok"].get<bool>());
    EXPECT_NE(parsed["payload"]["label"].get<std::string>().find("bad"), std::string::npos);
}

TEST(HardeningTests, InvalidUtf8InAnEventDoesNotThrow) {
    EXPECT_NO_THROW(ProtocolCodec::SerializeEvent("Test.Event", json{{"text", std::string("\xFF\xFE")}}));
}

TEST(HardeningTests, InvalidUtf8InAnErrorMessageDoesNotThrow) {
    EXPECT_NO_THROW(ProtocolCodec::SerializeFailure("id", Error{Protocol::ErrorCode::Internal, "bad \xC3"}));
}

TEST(HardeningTests, HandlerExceptionsBecomeInternalErrors) {
    CommandDispatcher dispatcher;
    ASSERT_TRUE(dispatcher.Register(std::make_unique<ThrowingHandler>()).has_value());
    const json request = {{"version", 1}, {"id", "x"}, {"type", "request"}, {"command", "Test.Throw"}, {"payload", json::object()}};
    const json response = json::parse(dispatcher.HandleMessage(request.dump()));
    EXPECT_FALSE(response["ok"].get<bool>());
    EXPECT_EQ(response["id"], "x");
    EXPECT_EQ(response["error"]["code"], "Internal");
}

TEST(HardeningTests, ResponsesWithBadTextStillReachTheClient) {
    CommandDispatcher dispatcher;
    ASSERT_TRUE(dispatcher.Register(std::make_unique<ThrowingHandler>()).has_value());
    const json request = {{"version", 1}, {"id", "y"}, {"type", "request"}, {"command", "Test.BadText"}, {"payload", json::object()}};
    const json response = json::parse(dispatcher.HandleMessage(request.dump()));
    EXPECT_TRUE(response["ok"].get<bool>());
    EXPECT_EQ(response["id"], "y");
}
