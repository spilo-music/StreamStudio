#include "StreamStudio/Storage/SecureFileStorage.hpp"

#include <windows.h>
#include <aclapi.h>
#include <sddl.h>
#include <wincrypt.h>

#include <array>
#include <cstring>
#include <fstream>
#include <iterator>
#include <system_error>

namespace StreamStudio {

namespace {

constexpr std::array<char, 4> Magic = {'S', 'S', 'C', '1'};
constexpr std::uintmax_t MaximumFileSize = 32ULL * 1024ULL * 1024ULL;
constexpr char EntropyText[] = "StreamStudio.SceneCollection.v1";

DATA_BLOB EntropyBlob() {
    DATA_BLOB blob{};
    blob.pbData = reinterpret_cast<BYTE*>(const_cast<char*>(EntropyText));
    blob.cbData = static_cast<DWORD>(sizeof(EntropyText) - 1);
    return blob;
}

void RestrictToCurrentUser(const std::filesystem::path& path) {
    PSECURITY_DESCRIPTOR descriptor = nullptr;
    if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(L"D:P(A;OICI;FA;;;OW)(A;OICI;FA;;;SY)", SDDL_REVISION_1,
                                                              &descriptor, nullptr)) {
        return;
    }
    BOOL present = FALSE;
    BOOL defaulted = FALSE;
    PACL acl = nullptr;
    if (GetSecurityDescriptorDacl(descriptor, &present, &acl, &defaulted) && present) {
        std::wstring native = path.wstring();
        SetNamedSecurityInfoW(native.data(), SE_FILE_OBJECT,
                              DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION, nullptr, nullptr, acl,
                              nullptr);
    }
    LocalFree(descriptor);
}

Result<std::string> Encrypt(const std::string& plain) {
    DATA_BLOB input{};
    input.pbData = reinterpret_cast<BYTE*>(const_cast<char*>(plain.data()));
    input.cbData = static_cast<DWORD>(plain.size());
    DATA_BLOB entropy = EntropyBlob();
    DATA_BLOB output{};
    if (!CryptProtectData(&input, L"StreamStudio scenes", &entropy, nullptr, nullptr, CRYPTPROTECT_UI_FORBIDDEN,
                          &output)) {
        return Fail(Protocol::ErrorCode::Internal, "the scene collection could not be encrypted");
    }
    std::string result(Magic.data(), Magic.size());
    result.append(reinterpret_cast<const char*>(output.pbData), output.cbData);
    LocalFree(output.pbData);
    return result;
}

Result<std::string> Decrypt(const std::string& stored) {
    if (stored.size() <= Magic.size() || std::memcmp(stored.data(), Magic.data(), Magic.size()) != 0) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "the scene collection file is not recognised");
    }
    DATA_BLOB input{};
    input.pbData = reinterpret_cast<BYTE*>(const_cast<char*>(stored.data() + Magic.size()));
    input.cbData = static_cast<DWORD>(stored.size() - Magic.size());
    DATA_BLOB entropy = EntropyBlob();
    DATA_BLOB output{};
    if (!CryptUnprotectData(&input, nullptr, &entropy, nullptr, nullptr, CRYPTPROTECT_UI_FORBIDDEN, &output)) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "the scene collection could not be decrypted or was altered");
    }
    std::string result(reinterpret_cast<const char*>(output.pbData), output.cbData);
    SecureZeroMemory(output.pbData, output.cbData);
    LocalFree(output.pbData);
    return result;
}

Result<std::optional<std::string>> ReadEncrypted(const std::filesystem::path& path) {
    std::error_code ignored;
    if (!std::filesystem::is_regular_file(path, ignored)) {
        return std::optional<std::string>{};
    }
    const auto size = std::filesystem::file_size(path, ignored);
    if (ignored || size > MaximumFileSize) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "the scene collection file has an unexpected size");
    }
    std::ifstream stream(path, std::ios::binary);
    if (!stream) {
        return Fail(Protocol::ErrorCode::Internal, "the scene collection file could not be opened");
    }
    const std::string stored((std::istreambuf_iterator<char>(stream)), std::istreambuf_iterator<char>());
    auto plain = Decrypt(stored);
    if (!plain) {
        return std::unexpected(plain.error());
    }
    return std::optional<std::string>{std::move(*plain)};
}

}

SecureFileStorage::SecureFileStorage(std::filesystem::path directory, std::string fileName)
    : directory_(std::move(directory)), fileName_(std::move(fileName)) {}

std::filesystem::path SecureFileStorage::Primary() const {
    return directory_ / fileName_;
}

std::filesystem::path SecureFileStorage::Backup() const {
    return directory_ / (fileName_ + ".bak");
}

std::filesystem::path SecureFileStorage::Temporary() const {
    return directory_ / (fileName_ + ".tmp");
}

Result<std::optional<std::string>> SecureFileStorage::Read() {
    auto primary = ReadEncrypted(Primary());
    if (primary && primary->has_value()) {
        return primary;
    }
    auto backup = ReadEncrypted(Backup());
    if (backup && backup->has_value()) {
        return backup;
    }
    if (!primary) {
        return std::unexpected(primary.error());
    }
    return primary;
}

Status SecureFileStorage::Write(const std::string& contents) {
    std::error_code error;
    std::filesystem::create_directories(directory_, error);
    if (error) {
        return Fail(Protocol::ErrorCode::Internal, "the data directory could not be created");
    }
    RestrictToCurrentUser(directory_);
    const auto encrypted = Encrypt(contents);
    if (!encrypted) {
        return std::unexpected(encrypted.error());
    }
    {
        std::ofstream stream(Temporary(), std::ios::binary | std::ios::trunc);
        if (!stream) {
            return Fail(Protocol::ErrorCode::Internal, "the scene collection could not be written");
        }
        stream.write(encrypted->data(), static_cast<std::streamsize>(encrypted->size()));
        stream.flush();
        if (!stream) {
            return Fail(Protocol::ErrorCode::Internal, "the scene collection could not be written");
        }
    }
    if (std::filesystem::is_regular_file(Primary(), error)) {
        std::filesystem::copy_file(Primary(), Backup(), std::filesystem::copy_options::overwrite_existing, error);
    }
    if (!MoveFileExW(Temporary().c_str(), Primary().c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
        std::filesystem::remove(Temporary(), error);
        return Fail(Protocol::ErrorCode::Internal, "the scene collection could not be saved");
    }
    return {};
}

Status SecureFileStorage::Erase() {
    std::error_code error;
    std::filesystem::remove(Primary(), error);
    std::filesystem::remove(Backup(), error);
    std::filesystem::remove(Temporary(), error);
    return {};
}

}
