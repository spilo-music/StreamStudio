#include "StreamStudio/Sources/SourcePropertyCatalog.hpp"

#include <algorithm>
#include <cmath>
#include <regex>
#include <utility>

namespace StreamStudio {

namespace {

using nlohmann::json;
using Protocol::PropertyDefinition;
using Protocol::PropertyOption;
using Protocol::PropertyType;

constexpr const char* SourceGroup = "Source";
constexpr const char* TransformGroup = "Transform";
constexpr const char* CropGroup = "Crop";
constexpr const char* BlendingGroup = "Blending";
constexpr double CanvasWidth = 1920.0;
constexpr double CanvasHeight = 1080.0;

const std::vector<std::string> VisualKinds = {"monitor_capture", "window_capture", "game_capture",
                                              "dshow_input",     "ffmpeg_source",  "image_source",
                                              "text_gdiplus",    "browser_source", "color_source_v3",
                                              "scene"};

const std::vector<std::string> AudioKinds = {"wasapi_input_capture", "wasapi_output_capture"};

PropertyDefinition Base(std::string key, std::string label, PropertyType type, const char* group,
                        json defaultValue) {
    PropertyDefinition definition;
    definition.key = std::move(key);
    definition.label = std::move(label);
    definition.type = type;
    definition.group = group;
    definition.defaultValue = std::move(defaultValue);
    return definition;
}

PropertyDefinition Bool(std::string key, std::string label, const char* group, bool defaultValue) {
    return Base(std::move(key), std::move(label), PropertyType::Bool, group, defaultValue);
}

PropertyDefinition Number(std::string key, std::string label, const char* group, PropertyType type,
                          double defaultValue, double minimum, double maximum, double step,
                          std::string suffix) {
    PropertyDefinition definition = Base(std::move(key), std::move(label), type, group,
                                         type == PropertyType::Int ? json(static_cast<std::int64_t>(defaultValue))
                                                                   : json(defaultValue));
    definition.min = minimum;
    definition.max = maximum;
    definition.step = step;
    definition.suffix = std::move(suffix);
    return definition;
}

PropertyDefinition Int(std::string key, std::string label, const char* group, std::int64_t defaultValue,
                       double minimum, double maximum, std::string suffix = {}) {
    return Number(std::move(key), std::move(label), group, PropertyType::Int,
                  static_cast<double>(defaultValue), minimum, maximum, 1.0, std::move(suffix));
}

PropertyDefinition Float(std::string key, std::string label, const char* group, double defaultValue,
                         double minimum, double maximum, double step, std::string suffix = {}) {
    return Number(std::move(key), std::move(label), group, PropertyType::Float, defaultValue, minimum, maximum,
                  step, std::move(suffix));
}

PropertyDefinition Text(std::string key, std::string label, const char* group, std::string defaultValue,
                        PropertyType type = PropertyType::Text) {
    return Base(std::move(key), std::move(label), type, group, std::move(defaultValue));
}

PropertyDefinition Color(std::string key, std::string label, const char* group, std::string defaultValue) {
    return Base(std::move(key), std::move(label), PropertyType::Color, group, std::move(defaultValue));
}

PropertyOption Option(json value, std::string label) {
    return PropertyOption{std::move(value), std::move(label)};
}

PropertyDefinition List(std::string key, std::string label, const char* group, json defaultValue,
                        std::vector<PropertyOption> options, bool allowCustomValue = false) {
    PropertyDefinition definition =
        Base(std::move(key), std::move(label), PropertyType::List, group, std::move(defaultValue));
    definition.options = std::move(options);
    definition.allowCustomValue = allowCustomValue;
    return definition;
}

PropertyDefinition When(PropertyDefinition definition, std::string key, json value) {
    definition.showWhenKey = std::move(key);
    definition.showWhenValue = std::move(value);
    return definition;
}

PropertyDefinition Described(PropertyDefinition definition, std::string description) {
    definition.description = std::move(description);
    return definition;
}

std::vector<PropertyOption> FromChoices(const std::vector<SourceChoice>& choices) {
    std::vector<PropertyOption> options;
    options.reserve(choices.size());
    for (const auto& choice : choices) {
        options.push_back(Option(choice.value, choice.label));
    }
    return options;
}

json FirstValueOr(const std::vector<SourceChoice>& choices, json fallback) {
    return choices.empty() ? std::move(fallback) : choices.front().value;
}

json PrimaryMonitor(const std::vector<SourceChoice>& monitors) {
    const auto primary = std::find_if(monitors.begin(), monitors.end(), [](const SourceChoice& choice) {
        return choice.label.find("(Primary Monitor)") != std::string::npos;
    });
    if (primary != monitors.end()) {
        return primary->value;
    }
    return FirstValueOr(monitors, json(0));
}

std::vector<PropertyOption> AlignmentOptions() {
    return {Option("TopLeft", "Top Left"),       Option("Top", "Top Center"),
            Option("TopRight", "Top Right"),     Option("Left", "Center Left"),
            Option("Center", "Center"),          Option("Right", "Center Right"),
            Option("BottomLeft", "Bottom Left"), Option("Bottom", "Bottom Center"),
            Option("BottomRight", "Bottom Right")};
}

void AppendTransform(std::vector<PropertyDefinition>& definitions, bool fitToCanvas) {
    const double positionX = CanvasWidth / 2.0;
    const double positionY = CanvasHeight / 2.0;
    definitions.push_back(Float("positionX", "Position X", TransformGroup, positionX, -100000.0, 100000.0, 1.0, "px"));
    definitions.push_back(Float("positionY", "Position Y", TransformGroup, positionY, -100000.0, 100000.0, 1.0, "px"));
    definitions.push_back(Float("rotation", "Rotation", TransformGroup, 0.0, -360.0, 360.0, 0.1, "deg"));
    definitions.push_back(Float("scaleX", "Scale X", TransformGroup, 100.0, 1.0, 10000.0, 0.1, "%"));
    definitions.push_back(Float("scaleY", "Scale Y", TransformGroup, 100.0, 1.0, 10000.0, 0.1, "%"));
    definitions.push_back(
        List("alignment", "Positional Alignment", TransformGroup, "Center",
             AlignmentOptions()));
    definitions.push_back(List("boundsType", "Bounding Box Type", TransformGroup, fitToCanvas ? "ScaleInner" : "None",
                               {Option("None", "No bounds"), Option("Stretch", "Stretch to bounds"),
                                Option("ScaleInner", "Scale to inner bounds"),
                                Option("ScaleOuter", "Scale to outer bounds"),
                                Option("ScaleToWidth", "Scale to width of bounds"),
                                Option("ScaleToHeight", "Scale to height of bounds"),
                                Option("MaxOnly", "Maximum size only")}));
    definitions.push_back(Float("boundsWidth", "Bounding Box Width", TransformGroup, CanvasWidth, 1.0, 100000.0, 1.0, "px"));
    definitions.push_back(Float("boundsHeight", "Bounding Box Height", TransformGroup, CanvasHeight, 1.0, 100000.0, 1.0, "px"));
    definitions.push_back(
        List("boundsAlignment", "Alignment in Bounding Box", TransformGroup, "Center", AlignmentOptions()));
    definitions.push_back(Int("cropLeft", "Crop Left", CropGroup, 0, 0.0, 100000.0, "px"));
    definitions.push_back(Int("cropRight", "Crop Right", CropGroup, 0, 0.0, 100000.0, "px"));
    definitions.push_back(Int("cropTop", "Crop Top", CropGroup, 0, 0.0, 100000.0, "px"));
    definitions.push_back(Int("cropBottom", "Crop Bottom", CropGroup, 0, 0.0, 100000.0, "px"));
    definitions.push_back(List("blendMode", "Blending Mode", BlendingGroup, "Normal",
                               {Option("Normal", "Normal"), Option("Additive", "Additive"),
                                Option("Subtract", "Subtract"), Option("Screen", "Screen"),
                                Option("Multiply", "Multiply"), Option("Lighten", "Lighten"),
                                Option("Darken", "Darken")}));
    definitions.push_back(List("blendMethod", "Blending Method", BlendingGroup, "Default",
                               {Option("Default", "Default"), Option("SrgbOff", "SRGB Off")}));
}

void AppendMonitorCapture(std::vector<PropertyDefinition>& out, const SourceChoices& choices) {
    out.push_back(List("method", "Capture Method", SourceGroup, 0,
                       {Option(0, "Automatic"), Option(1, "DXGI Desktop Duplication"),
                        Option(2, "Windows 10 (1903 and up)")}));
    out.push_back(List("monitor", "Display", SourceGroup, PrimaryMonitor(choices.monitors),
                       FromChoices(choices.monitors)));
    out.push_back(Bool("capture_cursor", "Capture Cursor", SourceGroup, true));
    out.push_back(Bool("force_sdr", "Force SDR", SourceGroup, false));
}

void AppendWindowPickers(std::vector<PropertyDefinition>& out, const SourceChoices& choices) {
    out.push_back(List("window", "Window", SourceGroup, FirstValueOr(choices.windows, json("")),
                       FromChoices(choices.windows), true));
    out.push_back(List("priority", "Window Match Priority", SourceGroup, 2,
                       {Option(0, "Match title, otherwise find window of same type"),
                        Option(1, "Match title, otherwise find window of same executable"),
                        Option(2, "Match title")}));
}

void AppendWindowCapture(std::vector<PropertyDefinition>& out, const SourceChoices& choices) {
    out.push_back(List("method", "Capture Method", SourceGroup, 0,
                       {Option(0, "Automatic"), Option(1, "BitBlt (Windows 7 and up)"),
                        Option(2, "Windows 10 (1903 and up)")}));
    AppendWindowPickers(out, choices);
    out.push_back(Bool("cursor", "Capture Cursor", SourceGroup, true));
    out.push_back(Bool("client_area", "Client Area", SourceGroup, true));
    out.push_back(Bool("compatibility", "Multi-adapter Compatibility", SourceGroup, false));
    out.push_back(Bool("force_sdr", "Force SDR", SourceGroup, false));
}

void AppendGameCapture(std::vector<PropertyDefinition>& out, const SourceChoices& choices) {
    out.push_back(List("capture_mode", "Mode", SourceGroup, "any_fullscreen",
                       {Option("any_fullscreen", "Capture any fullscreen application"),
                        Option("window", "Capture specific window"),
                        Option("hotkey", "Capture foreground window with hotkey")}));
    out.push_back(When(List("window", "Window", SourceGroup, FirstValueOr(choices.windows, json("")),
                            FromChoices(choices.windows), true),
                       "capture_mode", "window"));
    out.push_back(When(List("priority", "Window Match Priority", SourceGroup, 2,
                            {Option(0, "Match title, otherwise find window of same type"),
                             Option(1, "Match title, otherwise find window of same executable"),
                             Option(2, "Match title")}),
                       "capture_mode", "window"));
    out.push_back(Bool("capture_cursor", "Capture Cursor", SourceGroup, true));
    out.push_back(Bool("allow_transparency", "Allow Transparency", SourceGroup, false));
    out.push_back(Bool("capture_overlays", "Capture Third-Party Overlays (such as Steam)", SourceGroup, false));
    out.push_back(Bool("limit_framerate", "Limit Capture Framerate", SourceGroup, false));
    out.push_back(Bool("sli_compatibility", "SLI/Crossfire Capture Mode (Slow)", SourceGroup, false));
    out.push_back(Bool("anti_cheat_hook", "Use Anti-cheat Compatibility Hook", SourceGroup, true));
    out.push_back(Bool("force_scaling", "Force Scaling", SourceGroup, false));
    out.push_back(When(Text("scale_res", "Scale Resolution", SourceGroup, "1920x1080"), "force_scaling", true));
    out.push_back(Bool("hook_rate_fast", "Fast Hook Rate", SourceGroup, false));
    out.push_back(Bool("rgb10a2", "Use 10-bit Capture", SourceGroup, false));
}

void AppendVideoCaptureDevice(std::vector<PropertyDefinition>& out, const SourceChoices& choices) {
    out.push_back(List("video_device_id", "Device", SourceGroup, FirstValueOr(choices.cameras, json("")),
                       FromChoices(choices.cameras), true));
    out.push_back(List("res_type", "Resolution/FPS Type", SourceGroup, 0,
                       {Option(0, "Device Default"), Option(1, "Custom")}));
    out.push_back(When(List("resolution", "Resolution", SourceGroup, "1920x1080",
                            {Option("3840x2160", "3840x2160"), Option("2560x1440", "2560x1440"),
                             Option("1920x1080", "1920x1080"), Option("1600x900", "1600x900"),
                             Option("1280x720", "1280x720"), Option("1024x768", "1024x768"),
                             Option("800x600", "800x600"), Option("640x480", "640x480")},
                            true),
                       "res_type", 1));
    out.push_back(When(List("frame_interval", "FPS", SourceGroup, 0,
                            {Option(0, "Match Output FPS"), Option(1, "Highest FPS"), Option(2, "24"),
                             Option(3, "25"), Option(4, "30"), Option(5, "50"), Option(6, "60")}),
                       "res_type", 1));
    out.push_back(List("video_format", "Video Format", SourceGroup, "any",
                       {Option("any", "Any"), Option("ARGB", "ARGB"), Option("RGB24", "RGB24"),
                        Option("I420", "I420"), Option("NV12", "NV12"), Option("YV12", "YV12"),
                        Option("YVYU", "YVYU"), Option("YUY2", "YUY2"), Option("UYVY", "UYVY"),
                        Option("HDYC", "HDYC"), Option("MJPEG", "MJPEG"), Option("H264", "H264")}));
    out.push_back(List("color_space", "Color Space", SourceGroup, "default",
                       {Option("default", "Default"), Option("709", "Rec. 709"), Option("601", "Rec. 601")}));
    out.push_back(List("color_range", "Color Range", SourceGroup, "default",
                       {Option("default", "Default"), Option("partial", "Partial"), Option("full", "Full")}));
    out.push_back(List("buffering", "Buffering", SourceGroup, 0,
                       {Option(0, "Auto-Detect"), Option(1, "Enable"), Option(2, "Disable")}));
    out.push_back(Bool("deactivate_when_not_showing", "Deactivate When Not Showing", SourceGroup, false));
    out.push_back(Bool("flip_vertically", "Flip Vertically", SourceGroup, false));
}

void AppendMediaSource(std::vector<PropertyDefinition>& out) {
    out.push_back(Bool("is_local_file", "Local File", SourceGroup, true));
    out.push_back(When(Text("local_file", "File", SourceGroup, "", PropertyType::Path), "is_local_file", true));
    out.push_back(When(Bool("looping", "Loop", SourceGroup, false), "is_local_file", true));
    out.push_back(When(Text("input", "Input", SourceGroup, ""), "is_local_file", false));
    out.push_back(When(Text("input_format", "Input Format", SourceGroup, ""), "is_local_file", false));
    out.push_back(When(Int("buffering_mb", "Network Buffering", SourceGroup, 2, 1.0, 16.0, "MB"), "is_local_file",
                       false));
    out.push_back(When(Int("reconnect_delay_sec", "Reconnect Delay", SourceGroup, 10, 1.0, 60.0, "s"),
                       "is_local_file", false));
    out.push_back(Bool("restart_on_activate", "Restart Playback When Source Becomes Active", SourceGroup, true));
    out.push_back(Bool("clear_on_media_end", "Show Nothing When Playback Ends", SourceGroup, true));
    out.push_back(Bool("close_when_inactive", "Close File When Inactive", SourceGroup, false));
    out.push_back(Bool("hw_decode", "Use Hardware Decoding When Available", SourceGroup, false));
    out.push_back(Int("speed_percent", "Speed", SourceGroup, 100, 1.0, 200.0, "%"));
    out.push_back(List("color_range", "YUV Color Range", SourceGroup, 0,
                       {Option(0, "Auto"), Option(1, "Partial"), Option(2, "Full")}));
}

void AppendImage(std::vector<PropertyDefinition>& out) {
    out.push_back(Text("file", "Image File", SourceGroup, "", PropertyType::Path));
    out.push_back(Bool("unload", "Unload Image When Not Showing", SourceGroup, false));
    out.push_back(Bool("linear_alpha", "Linear Alpha Blending", SourceGroup, false));
}

void AppendText(std::vector<PropertyDefinition>& out) {
    out.push_back(Bool("read_from_file", "Read From File", SourceGroup, false));
    out.push_back(When(Text("text", "Text", SourceGroup, "Text", PropertyType::Multiline), "read_from_file", false));
    out.push_back(When(Text("file", "Text File", SourceGroup, "", PropertyType::Path), "read_from_file", true));
    out.push_back(List("font_face", "Font", SourceGroup, "Arial",
                       {Option("Arial", "Arial"), Option("Calibri", "Calibri"), Option("Cambria", "Cambria"),
                        Option("Consolas", "Consolas"), Option("Courier New", "Courier New"),
                        Option("Georgia", "Georgia"), Option("Impact", "Impact"),
                        Option("Segoe UI", "Segoe UI"), Option("Tahoma", "Tahoma"),
                        Option("Times New Roman", "Times New Roman"), Option("Trebuchet MS", "Trebuchet MS"),
                        Option("Verdana", "Verdana")},
                       true));
    out.push_back(Int("font_size", "Font Size", SourceGroup, 36, 1.0, 1000.0, "px"));
    out.push_back(Bool("font_bold", "Bold", SourceGroup, false));
    out.push_back(Bool("font_italic", "Italic", SourceGroup, false));
    out.push_back(Bool("font_underline", "Underline", SourceGroup, false));
    out.push_back(Bool("font_strikeout", "Strikeout", SourceGroup, false));
    out.push_back(Color("color", "Color", SourceGroup, "#FFFFFF"));
    out.push_back(Int("opacity", "Opacity", SourceGroup, 100, 0.0, 100.0, "%"));
    out.push_back(Bool("gradient", "Gradient", SourceGroup, false));
    out.push_back(When(Color("gradient_color", "Gradient Color", SourceGroup, "#FFFFFF"), "gradient", true));
    out.push_back(When(Int("gradient_opacity", "Gradient Opacity", SourceGroup, 100, 0.0, 100.0, "%"), "gradient",
                       true));
    out.push_back(When(Float("gradient_dir", "Gradient Direction", SourceGroup, 90.0, 0.0, 360.0, 1.0, "deg"),
                       "gradient", true));
    out.push_back(Color("bk_color", "Background Color", SourceGroup, "#000000"));
    out.push_back(Int("bk_opacity", "Background Opacity", SourceGroup, 0, 0.0, 100.0, "%"));
    out.push_back(List("align", "Alignment", SourceGroup, "left",
                       {Option("left", "Left"), Option("center", "Center"), Option("right", "Right")}));
    out.push_back(List("valign", "Vertical Alignment", SourceGroup, "top",
                       {Option("top", "Top"), Option("center", "Center"), Option("bottom", "Bottom")}));
    out.push_back(Bool("outline", "Outline", SourceGroup, false));
    out.push_back(When(Int("outline_size", "Outline Size", SourceGroup, 2, 1.0, 20.0, "px"), "outline", true));
    out.push_back(When(Color("outline_color", "Outline Color", SourceGroup, "#000000"), "outline", true));
    out.push_back(When(Int("outline_opacity", "Outline Opacity", SourceGroup, 100, 0.0, 100.0, "%"), "outline",
                       true));
    out.push_back(Bool("extents", "Use Custom Text Extents", SourceGroup, false));
    out.push_back(When(Int("extents_cx", "Width", SourceGroup, 100, 32.0, 8000.0, "px"), "extents", true));
    out.push_back(When(Int("extents_cy", "Height", SourceGroup, 100, 32.0, 8000.0, "px"), "extents", true));
    out.push_back(When(Bool("extents_wrap", "Word Wrap", SourceGroup, true), "extents", true));
}

void AppendBrowser(std::vector<PropertyDefinition>& out) {
    out.push_back(Bool("is_local_file", "Local File", SourceGroup, false));
    out.push_back(When(Text("url", "URL", SourceGroup, "https://obsproject.com/browser-source"), "is_local_file",
                       false));
    out.push_back(When(Text("local_file", "Local File", SourceGroup, "", PropertyType::Path), "is_local_file", true));
    out.push_back(Int("width", "Width", SourceGroup, static_cast<int>(CanvasWidth), 1.0, 16384.0, "px"));
    out.push_back(Int("height", "Height", SourceGroup, static_cast<int>(CanvasHeight), 1.0, 16384.0, "px"));
    out.push_back(Bool("fps_custom", "Use Custom Frame Rate", SourceGroup, false));
    out.push_back(When(Int("fps", "FPS", SourceGroup, 30, 1.0, 60.0), "fps_custom", true));
    out.push_back(Bool("reroute_audio", "Control Audio via OBS", SourceGroup, false));
    out.push_back(Text("css", "Custom CSS", SourceGroup,
                       "body { background-color: rgba(0, 0, 0, 0); margin: 0px auto; overflow: hidden; }",
                       PropertyType::Multiline));
    out.push_back(Bool("shutdown", "Shutdown Source When Not Visible", SourceGroup, false));
    out.push_back(Bool("restart_when_active", "Refresh Browser When Scene Becomes Active", SourceGroup, false));
}

void AppendColorSource(std::vector<PropertyDefinition>& out) {
    out.push_back(Color("color", "Color", SourceGroup, "#D1D1D1"));
    out.push_back(Int("opacity", "Opacity", SourceGroup, 100, 0.0, 100.0, "%"));
    out.push_back(Int("width", "Width", SourceGroup, 1920, 1.0, 16384.0, "px"));
    out.push_back(Int("height", "Height", SourceGroup, 1080, 1.0, 16384.0, "px"));
}

void AppendAudioCapture(std::vector<PropertyDefinition>& out, const std::vector<SourceChoice>& devices) {
    out.push_back(List("device_id", "Device", SourceGroup, FirstValueOr(devices, json("default")),
                       FromChoices(devices)));
    out.push_back(Bool("use_device_timestamps", "Use Device Timestamps", SourceGroup, false));
}

bool Contains(const std::vector<std::string>& kinds, const std::string& kind) {
    return std::find(kinds.begin(), kinds.end(), kind) != kinds.end();
}

bool IsIntegral(const json& value) {
    if (value.is_number_integer()) {
        return true;
    }
    return value.is_number_float() && std::floor(value.get<double>()) == value.get<double>();
}

Status Reject(const PropertyDefinition& definition, const std::string& reason) {
    return Fail(Protocol::ErrorCode::InvalidPayload, definition.label + ": " + reason);
}

Status ValidateOne(const PropertyDefinition& definition, const json& value) {
    switch (definition.type) {
    case PropertyType::Bool:
        return value.is_boolean() ? Status{} : Reject(definition, "expected true or false");
    case PropertyType::Int:
    case PropertyType::Float: {
        const bool integer = definition.type == PropertyType::Int;
        if (!value.is_number() || (integer && !IsIntegral(value))) {
            return Reject(definition, integer ? "expected a whole number" : "expected a number");
        }
        const double number = value.get<double>();
        if (definition.min < definition.max && (number < definition.min || number > definition.max)) {
            return Reject(definition, "must be between " + std::to_string(definition.min) + " and " +
                                          std::to_string(definition.max));
        }
        return {};
    }
    case PropertyType::Text:
    case PropertyType::Multiline:
    case PropertyType::Path:
        return value.is_string() ? Status{} : Reject(definition, "expected text");
    case PropertyType::Color: {
        static const std::regex pattern("^#[0-9a-fA-F]{6}$");
        if (!value.is_string() || !std::regex_match(value.get<std::string>(), pattern)) {
            return Reject(definition, "expected a colour like #RRGGBB");
        }
        return {};
    }
    case PropertyType::List: {
        if (definition.allowCustomValue && value.is_string()) {
            return {};
        }
        const bool known = std::any_of(definition.options.begin(), definition.options.end(),
                                       [&value](const PropertyOption& option) { return option.value == value; });
        return known ? Status{} : Reject(definition, "not one of the available options");
    }
    }
    return Reject(definition, "unsupported property type");
}

}

bool SourcePropertyCatalog::IsKnownKind(const std::string& kind) const {
    return Contains(VisualKinds, kind) || Contains(AudioKinds, kind);
}

std::vector<PropertyDefinition> SourcePropertyCatalog::Definitions(const std::string& kind,
                                                                   const SourceChoices& choices) const {
    std::vector<PropertyDefinition> definitions;
    if (kind == "monitor_capture") {
        AppendMonitorCapture(definitions, choices);
    } else if (kind == "window_capture") {
        AppendWindowCapture(definitions, choices);
    } else if (kind == "game_capture") {
        AppendGameCapture(definitions, choices);
    } else if (kind == "dshow_input") {
        AppendVideoCaptureDevice(definitions, choices);
    } else if (kind == "ffmpeg_source") {
        AppendMediaSource(definitions);
    } else if (kind == "image_source") {
        AppendImage(definitions);
    } else if (kind == "text_gdiplus") {
        AppendText(definitions);
    } else if (kind == "browser_source") {
        AppendBrowser(definitions);
    } else if (kind == "color_source_v3") {
        AppendColorSource(definitions);
    } else if (kind == "wasapi_input_capture") {
        AppendAudioCapture(definitions, choices.audioInputs);
    } else if (kind == "wasapi_output_capture") {
        AppendAudioCapture(definitions, choices.audioOutputs);
    }
    if (Contains(VisualKinds, kind)) {
        const bool fitToCanvas =
            kind != "text_gdiplus" && kind != "color_source_v3" && kind != "browser_source";
        AppendTransform(definitions, fitToCanvas);
    }
    return definitions;
}

std::vector<PropertyDefinition> SourcePropertyCatalog::TransformDefinitions(const std::string& kind) const {
    std::vector<PropertyDefinition> definitions;
    if (Contains(VisualKinds, kind)) {
        const bool fitToCanvas =
            kind != "text_gdiplus" && kind != "color_source_v3" && kind != "browser_source";
        AppendTransform(definitions, fitToCanvas);
    }
    return definitions;
}

json SourcePropertyCatalog::NativeDefaultOverrides(const std::string& kind) const {
    if (kind == "monitor_capture") {
        return json{{"method", 2}};
    }
    if (kind == "browser_source") {
        return json{{"width", static_cast<int>(CanvasWidth)}, {"height", static_cast<int>(CanvasHeight)}};
    }
    return json::object();
}

json SourcePropertyCatalog::Defaults(const std::vector<PropertyDefinition>& definitions) {
    json values = json::object();
    for (const auto& definition : definitions) {
        values[definition.key] = definition.defaultValue;
    }
    return values;
}

Status SourcePropertyCatalog::Validate(const std::vector<PropertyDefinition>& definitions, const json& values) {
    if (!values.is_object()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "values must be an object");
    }
    for (const auto& [key, value] : values.items()) {
        const auto definition = std::find_if(definitions.begin(), definitions.end(),
                                             [&key](const PropertyDefinition& candidate) {
                                                 return candidate.key == key;
                                             });
        if (definition == definitions.end()) {
            return Fail(Protocol::ErrorCode::InvalidPayload, "unknown property: " + key);
        }
        if (auto status = ValidateOne(*definition, value); !status) {
            return status;
        }
    }
    return {};
}

}
