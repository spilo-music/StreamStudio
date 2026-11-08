#pragma once

#include <functional>
#include <set>
#include <string>
#include <vector>

namespace StreamStudio {

inline constexpr const char* SceneSourceKind = "scene";

using NestedSceneLookup = std::function<std::vector<std::string>(const std::string&)>;

inline bool CreatesSceneCycle(const std::string& parent, const std::string& target, const NestedSceneLookup& nested) {
    if (parent == target) {
        return true;
    }
    std::set<std::string> visited;
    std::vector<std::string> pending{target};
    while (!pending.empty()) {
        const std::string current = std::move(pending.back());
        pending.pop_back();
        if (!visited.insert(current).second) {
            continue;
        }
        for (const std::string& child : nested(current)) {
            if (child == parent) {
                return true;
            }
            pending.push_back(child);
        }
    }
    return false;
}

}
