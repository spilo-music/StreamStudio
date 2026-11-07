#pragma once

#include "StreamStudio/Core/Configuration.hpp"
#include "StreamStudio/Core/Error.hpp"
#include "StreamStudio/Utilities/CommandLine.hpp"

namespace StreamStudio {

class ConfigurationLoader {
public:
    Result<Configuration> Load(const CommandLine& commandLine) const;

private:
    Status ApplyFile(const std::filesystem::path& path, Configuration& configuration) const;
    Status ApplyCommandLine(const CommandLine& commandLine, Configuration& configuration) const;
    Status Validate(const Configuration& configuration) const;
};

}
