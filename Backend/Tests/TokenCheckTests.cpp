#include <gtest/gtest.h>

#include "StreamStudio/Ipc/TokenCheck.hpp"

using namespace StreamStudio;

TEST(TokenCheckTests, AcceptsTheTokenAsAQueryItem) {
    EXPECT_TRUE(UriCarriesToken("/?token=abc123", "abc123"));
    EXPECT_TRUE(UriCarriesToken("/socket?room=1&token=abc123", "abc123"));
    EXPECT_TRUE(UriCarriesToken("/socket?token=abc123&room=1", "abc123"));
}

TEST(TokenCheckTests, RejectsAWrongOrMissingToken) {
    EXPECT_FALSE(UriCarriesToken("/", "abc123"));
    EXPECT_FALSE(UriCarriesToken("/?token=abc124", "abc123"));
    EXPECT_FALSE(UriCarriesToken("/?token=abc12", "abc123"));
    EXPECT_FALSE(UriCarriesToken("/?token=abc1234", "abc123"));
    EXPECT_FALSE(UriCarriesToken("/?token=", "abc123"));
}

TEST(TokenCheckTests, OnlyAWholeParameterNameCounts) {
    EXPECT_FALSE(UriCarriesToken("/?mytoken=abc123", "abc123"));
    EXPECT_FALSE(UriCarriesToken("/token=abc123", "abc123"));
    EXPECT_FALSE(UriCarriesToken("/path/token=abc123?x=1", "abc123"));
    EXPECT_TRUE(UriCarriesToken("/?mytoken=zzz&token=abc123", "abc123"));
}
