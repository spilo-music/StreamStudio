#pragma once

#include <filesystem>
#include <string>

#include "StreamStudio/Storage/ICollectionStorage.hpp"

namespace StreamStudio {

class SecureFileStorage final : public ICollectionStorage {
public:
    SecureFileStorage(std::filesystem::path directory, std::string fileName);

    Result<std::optional<std::string>> Read() override;
    Status Write(const std::string& contents) override;
    Status Erase() override;

private:
    std::filesystem::path Primary() const;
    std::filesystem::path Backup() const;
    std::filesystem::path Temporary() const;

    std::filesystem::path directory_;
    std::string fileName_;
};

}
