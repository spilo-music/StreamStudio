#include <gtest/gtest.h>

#include <thread>

#include "StreamStudio/Core/ConfigurationLoader.hpp"
#include "StreamStudio/Core/EventQueue.hpp"

using namespace StreamStudio;

namespace {

Result<Configuration> LoadFrom(std::vector<const char*> arguments) {
    arguments.insert(arguments.begin(), "backend");
    const CommandLine commandLine(static_cast<int>(arguments.size()), arguments.data());
    return ConfigurationLoader().Load(commandLine);
}

}

TEST(EventQueueTests, DeliversInOrderAcrossThreads) {
    EventQueue<int> queue;
    std::thread producer([&queue] {
        for (int value = 0; value < 100; ++value) {
            queue.Push(value);
        }
        queue.Close();
    });
    int expected = 0;
    while (auto value = queue.Pop()) {
        EXPECT_EQ(*value, expected++);
    }
    producer.join();
    EXPECT_EQ(expected, 100);
}

TEST(EventQueueTests, RefusesPushAfterClose) {
    EventQueue<int> queue;
    queue.Close();
    EXPECT_FALSE(queue.Push(1));
    EXPECT_FALSE(queue.Pop().has_value());
}

TEST(ConfigurationLoaderTests, RequiresAuthToken) {
    const auto configuration = LoadFrom({"--port", "5000"});
    ASSERT_FALSE(configuration.has_value());
    EXPECT_EQ(configuration.error().code, Protocol::ErrorCode::Unauthorized);
}

TEST(ConfigurationLoaderTests, ReadsCommandLineValues) {
    const auto configuration = LoadFrom({"--port", "5000", "--token", "abc", "--parent-pid", "42", "--simulate-obs"});
    ASSERT_TRUE(configuration.has_value());
    EXPECT_EQ(configuration->port, 5000);
    EXPECT_EQ(configuration->authToken, "abc");
    EXPECT_EQ(configuration->parentProcessId, 42u);
    EXPECT_TRUE(configuration->obs.useSimulatedGateway);
}

TEST(ConfigurationLoaderTests, FramePortDefaultsToTheNextPort) {
    const auto configuration = LoadFrom({"--port", "5000", "--token", "abc"});
    ASSERT_TRUE(configuration.has_value());
    EXPECT_EQ(configuration->framePort, 5001);
}

TEST(ConfigurationLoaderTests, ReadsAnExplicitFramePort) {
    const auto configuration = LoadFrom({"--port", "5000", "--frame-port", "6000", "--token", "abc"});
    ASSERT_TRUE(configuration.has_value());
    EXPECT_EQ(configuration->framePort, 6000);
}

TEST(ConfigurationLoaderTests, RejectsAFramePortEqualToThePort) {
    EXPECT_FALSE(LoadFrom({"--port", "5000", "--frame-port", "5000", "--token", "abc"}).has_value());
}

TEST(ConfigurationLoaderTests, RejectsInvalidPort) {
    EXPECT_FALSE(LoadFrom({"--port", "70000", "--token", "abc"}).has_value());
    EXPECT_FALSE(LoadFrom({"--port", "abc", "--token", "abc"}).has_value());
}

TEST(ConfigurationLoaderTests, RejectsMissingConfigFile) {
    const auto configuration = LoadFrom({"--config", "DoesNotExist.json", "--token", "abc"});
    ASSERT_FALSE(configuration.has_value());
    EXPECT_EQ(configuration.error().code, Protocol::ErrorCode::NotFound);
}
