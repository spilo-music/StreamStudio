#include <gtest/gtest.h>

#include "StreamStudio/Utilities/WindowsStrings.hpp"

using namespace StreamStudio;

TEST(PathText, ConvertsNonAsciiFolderNamesToUtf8) {
    const std::filesystem::path path(L"C:\\Users\\Gell\u00e9rt\\AppData\\Local\\Programs\\StreamStudio");
    EXPECT_EQ(PathToUtf8(path), "C:/Users/Gell\xC3\xA9rt/AppData/Local/Programs/StreamStudio");
}

TEST(PathText, KeepsPlainAsciiPathsUnchanged) {
    EXPECT_EQ(PathToUtf8(std::filesystem::path(L"C:\\Apps\\StreamStudio\\core")), "C:/Apps/StreamStudio/core");
}

TEST(PathText, HandlesEmptyPaths) {
    EXPECT_EQ(PathToUtf8(std::filesystem::path()), "");
}
