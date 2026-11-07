#pragma once

#include "StreamStudio/Sources/ISourceChoiceProvider.hpp"

namespace StreamStudio {

class WindowsSourceChoiceProvider final : public ISourceChoiceProvider {
public:
    std::vector<SourceChoice> Monitors() const override;
    std::vector<SourceChoice> Windows() const override;
    std::vector<SourceChoice> Cameras() const override;
};

}
