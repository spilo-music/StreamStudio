#include <gtest/gtest.h>

#include "StreamStudio/Obs/SimulatedObsGateway.hpp"
#include "StreamStudio/Streaming/RecordingManager.hpp"

using namespace StreamStudio;

namespace {

std::filesystem::path TemporaryDirectory(const std::string& name) {
    const auto path = std::filesystem::temp_directory_path() / ("StreamStudioRecordingTests-" + name);
    std::filesystem::remove_all(path);
    return path;
}

class RecordingManagerTests : public ::testing::Test {
protected:
    RecordingManagerTests() : directory(TemporaryDirectory("recordings")), manager(gateway) {
        EXPECT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    }

    ~RecordingManagerTests() override {
        std::error_code ignored;
        std::filesystem::remove_all(directory, ignored);
    }

    std::filesystem::path path(const std::string& name) const {
        return (directory / name).generic_string();
    }

    std::filesystem::path directory;
    SimulatedObsGateway gateway;
    RecordingManager manager;
};

}

TEST_F(RecordingManagerTests, StartsAndStopsWithAnOrdinaryPath) {
    ASSERT_TRUE(manager.Start(path("stream.mkv")).has_value());
    EXPECT_TRUE(manager.IsRecording());
    ASSERT_TRUE(manager.Stop().has_value());
    EXPECT_FALSE(manager.IsRecording());
}

TEST_F(RecordingManagerTests, RejectsANetworkPath) {
    const auto status = manager.Start(std::filesystem::path(LR"(\\server\share\stream.mkv)"));
    ASSERT_FALSE(status.has_value());
    EXPECT_EQ(status.error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_FALSE(manager.IsRecording());
}

TEST_F(RecordingManagerTests, RejectsPathTraversal) {
    const auto status = manager.Start(path("../../Windows/System32/stream.mkv"));
    ASSERT_FALSE(status.has_value());
    EXPECT_EQ(status.error().code, Protocol::ErrorCode::InvalidPayload);
}

TEST_F(RecordingManagerTests, RejectsAnUnknownExtension) {
    EXPECT_EQ(manager.Start(path("stream.exe")).error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(manager.Start(path("hosts")).error().code, Protocol::ErrorCode::InvalidPayload);
}

TEST_F(RecordingManagerTests, AcceptsEveryKnownExtensionCaseInsensitively) {
    for (const char* extension : {"mkv", "MP4", "Mov", "flv", "TS"}) {
        SimulatedObsGateway freshGateway;
        ASSERT_TRUE(freshGateway.Initialize(ObsSettings{}).has_value());
        RecordingManager fresh(freshGateway);
        const auto target = path(std::string("stream.") + extension);
        EXPECT_TRUE(fresh.Start(target).has_value()) << target.string();
    }
}

TEST_F(RecordingManagerTests, RejectsStartingTwice) {
    ASSERT_TRUE(manager.Start(path("stream.mkv")).has_value());
    EXPECT_EQ(manager.Start(path("other.mkv")).error().code, Protocol::ErrorCode::InvalidState);
}

TEST_F(RecordingManagerTests, RejectsStoppingWhenNotRecording) {
    EXPECT_EQ(manager.Stop().error().code, Protocol::ErrorCode::InvalidState);
}
