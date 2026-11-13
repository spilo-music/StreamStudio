cmake_minimum_required(VERSION 3.28)

project(StreamStudioBackend VERSION 0.1.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 23)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_POLICY_VERSION_MINIMUM 3.5)

set(STREAMSTUDIO_LIBOBS_MODE "AUTO" CACHE STRING "AUTO, ON or OFF")
set_property(CACHE STREAMSTUDIO_LIBOBS_MODE PROPERTY STRINGS AUTO ON OFF)
set(STREAMSTUDIO_BACKEND_OUTPUT_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../Frontend/Resources/Backend/bin/64bit" CACHE PATH "" FORCE)
set(STREAMSTUDIO_OBS_DIR "" CACHE PATH "OBS Studio checkout that has been built into build_x64, used when libobs is not installed")

include(FetchContent)

set(JSON_BuildTests OFF CACHE BOOL "" FORCE)
set(JSON_Install OFF CACHE BOOL "" FORCE)
set(USE_TLS OFF CACHE BOOL "" FORCE)
set(USE_ZLIB OFF CACHE BOOL "" FORCE)
set(USE_WS OFF CACHE BOOL "" FORCE)
set(USE_TEST OFF CACHE BOOL "" FORCE)
set(gtest_force_shared_crt ON CACHE BOOL "" FORCE)
set(INSTALL_GTEST OFF CACHE BOOL "" FORCE)

FetchContent_Declare(
    NlohmannJson
    URL https://github.com/nlohmann/json/releases/download/v3.12.0/json.tar.xz
    DOWNLOAD_EXTRACT_TIMESTAMP TRUE
)
FetchContent_Declare(
    IxWebSocket
    URL https://github.com/machinezone/IXWebSocket/archive/refs/tags/v11.4.6.zip
    DOWNLOAD_EXTRACT_TIMESTAMP TRUE
)
FetchContent_Declare(
    GoogleTest
    URL https://github.com/google/googletest/archive/refs/tags/v1.17.0.zip
    DOWNLOAD_EXTRACT_TIMESTAMP TRUE
)
FetchContent_MakeAvailable(NlohmannJson IxWebSocket GoogleTest)

set(STREAMSTUDIO_WITH_LIBOBS OFF)
if(NOT STREAMSTUDIO_LIBOBS_MODE STREQUAL "OFF")
    find_package(libobs CONFIG QUIET)
    if(libobs_FOUND)
        set(STREAMSTUDIO_WITH_LIBOBS ON)
    elseif(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/../ThirdParty/Obs/lib/obs.lib" AND NOT STREAMSTUDIO_OBS_DIR)
        set(STREAMSTUDIO_OBS_SDK "${CMAKE_CURRENT_SOURCE_DIR}/../ThirdParty/Obs")
        add_library(OBS::libobs SHARED IMPORTED GLOBAL)
        set_target_properties(OBS::libobs PROPERTIES
            IMPORTED_IMPLIB "${STREAMSTUDIO_OBS_SDK}/lib/obs.lib"
            IMPORTED_LOCATION "${STREAMSTUDIO_OBS_SDK}/runtime/bin/64bit/obs.dll"
            INTERFACE_INCLUDE_DIRECTORIES "${STREAMSTUDIO_OBS_SDK}/include;${STREAMSTUDIO_OBS_SDK}/include/w32-pthreads"
            INTERFACE_COMPILE_DEFINITIONS HAVE_OBSCONFIG_H)
        set(STREAMSTUDIO_WITH_LIBOBS ON)
        message(STATUS "Using the bundled OBS SDK in ${STREAMSTUDIO_OBS_SDK}")
    elseif(STREAMSTUDIO_OBS_DIR AND EXISTS "${STREAMSTUDIO_OBS_DIR}/build_x64/libobs/RelWithDebInfo/obs.lib")
        file(GLOB STREAMSTUDIO_OBS_DEPS_DIRS "${STREAMSTUDIO_OBS_DIR}/.deps/obs-deps-[0-9]*-x64")
        list(GET STREAMSTUDIO_OBS_DEPS_DIRS 0 STREAMSTUDIO_OBS_DEPS_DIR)
        add_library(OBS::libobs SHARED IMPORTED GLOBAL)
        set_target_properties(OBS::libobs PROPERTIES
            IMPORTED_IMPLIB "${STREAMSTUDIO_OBS_DIR}/build_x64/libobs/RelWithDebInfo/obs.lib"
            IMPORTED_LOCATION "${STREAMSTUDIO_OBS_DIR}/build_x64/libobs/RelWithDebInfo/obs.dll"
            INTERFACE_INCLUDE_DIRECTORIES
                "${STREAMSTUDIO_OBS_DIR}/libobs;${STREAMSTUDIO_OBS_DIR}/build_x64/config;${STREAMSTUDIO_OBS_DEPS_DIR}/include;${STREAMSTUDIO_OBS_DIR}/deps/w32-pthreads"
            INTERFACE_COMPILE_DEFINITIONS HAVE_OBSCONFIG_H)
        set(STREAMSTUDIO_WITH_LIBOBS ON)
        message(STATUS "Using the OBS Studio build in ${STREAMSTUDIO_OBS_DIR}")
    elseif(STREAMSTUDIO_LIBOBS_MODE STREQUAL "ON")
        message(FATAL_ERROR "libobs was not found. Set CMAKE_PREFIX_PATH to an installed OBS Studio build.")
    else()
        message(WARNING "libobs not found: building with the simulated OBS gateway only.")
    endif()
endif()

file(GLOB_RECURSE STREAMSTUDIO_SOURCES CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/Source/*.cpp")
list(FILTER STREAMSTUDIO_SOURCES EXCLUDE REGEX "Source/Application/Main\.cpp$")
if(NOT STREAMSTUDIO_WITH_LIBOBS)
    list(FILTER STREAMSTUDIO_SOURCES EXCLUDE REGEX "LibObsGateway\.cpp$")
endif()

add_library(StreamStudioCore STATIC ${STREAMSTUDIO_SOURCES})
target_include_directories(StreamStudioCore PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}/Include")
target_link_libraries(StreamStudioCore PUBLIC nlohmann_json::nlohmann_json ixwebsocket pdh ole32 setupapi crypt32 advapi32 shell32)
target_compile_definitions(StreamStudioCore PUBLIC
    NOMINMAX
    WIN32_LEAN_AND_MEAN
    STREAMSTUDIO_VERSION="${PROJECT_VERSION}"
)
if(MSVC)
    target_compile_options(StreamStudioCore PUBLIC /W4 /permissive- /utf-8 /EHsc)
endif()
if(STREAMSTUDIO_WITH_LIBOBS)
    target_link_libraries(StreamStudioCore PUBLIC OBS::libobs)
    target_compile_definitions(StreamStudioCore PUBLIC STREAMSTUDIO_WITH_LIBOBS)
endif()

add_executable(StreamStudioBackend Source/Application/Main.cpp)
target_link_libraries(StreamStudioBackend PRIVATE StreamStudioCore)
set_target_properties(StreamStudioBackend PROPERTIES
    RUNTIME_OUTPUT_DIRECTORY "${STREAMSTUDIO_BACKEND_OUTPUT_DIR}"
    RUNTIME_OUTPUT_DIRECTORY_DEBUG "${STREAMSTUDIO_BACKEND_OUTPUT_DIR}"
    RUNTIME_OUTPUT_DIRECTORY_RELEASE "${STREAMSTUDIO_BACKEND_OUTPUT_DIR}"
)

enable_testing()
file(GLOB_RECURSE STREAMSTUDIO_TEST_SOURCES CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/Tests/*.cpp")
add_executable(StreamStudioTests ${STREAMSTUDIO_TEST_SOURCES})
target_link_libraries(StreamStudioTests PRIVATE StreamStudioCore GTest::gtest_main)
include(GoogleTest)
gtest_discover_tests(StreamStudioTests)
