cmake_minimum_required(VERSION 3.22)
project(screenmix C)
find_package(openssl REQUIRED CONFIG)
file(GLOB UX uxplay/*.c uxplay/mdnsd/*.c uxplay/playfair/*.c uxplay/fairplay_v2/*.c uxplay/llhttp/*.c)
file(GLOB PLIST plist/src/*.c plist/libcnary/*.c)
add_library(screenmix SHARED bridge.c ${UX} ${PLIST})
target_include_directories(screenmix PRIVATE uxplay uxplay/mdnsd uxplay/playfair uxplay/fairplay_v2 uxplay/llhttp
    plist/include plist/src plist/libcnary/include)
target_compile_definitions(screenmix PRIVATE _GNU_SOURCE OPENSSL_API_COMPAT=0x10101000L PLIST_210 PLIST_230
    HAVE_STRNDUP PACKAGE_VERSION="2.3.0" NOHOLD)
target_compile_options(screenmix PRIVATE -O2 -w -fvisibility=hidden)
target_link_libraries(screenmix openssl::crypto log)
target_link_options(screenmix PRIVATE -Wl,-z,max-page-size=16384)
