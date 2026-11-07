#pragma once

namespace StreamStudio {

class ISystemStatsSampler {
public:
    virtual ~ISystemStatsSampler() = default;

    virtual double CpuUsagePercent() = 0;
    virtual double GpuUsagePercent() = 0;
};

}
