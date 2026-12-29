// Міст між AirPlay-ядром (UxPlay, GPLv3) і Java. Кожен слот — окремий приймач зі своїм ім'ям.
#include <jni.h>
#include <pthread.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <android/log.h>
#include "raop.h"
#include "logger.h"
#define TAG "ScreenMixAirPlay"

char screenmix_host[64] = "ScreenMix"; // ім'я пристрою для mDNS, див. dnssd_mdnsd.c

static JavaVM *vm;
static jclass cls;
static jmethodID mVideo, mClient, mStop, mLost;
static pthread_key_t key;

typedef struct { volatile time_t beat; int slot; raop_t *raop; dnssd_t *dnssd; double volume; } rx_t;

static void detach(void *p) { (*vm)->DetachCurrentThread(vm); }
static JNIEnv *env(void) {
    JNIEnv *e = NULL;
    if ((*vm)->GetEnv(vm, (void **) &e, JNI_VERSION_1_6) == JNI_OK) return e;
    if ((*vm)->AttachCurrentThread(vm, &e, NULL) != JNI_OK) return NULL;
    pthread_setspecific(key, e);
    return e;
}
static void done(JNIEnv *e) { if ((*e)->ExceptionCheck(e)) { (*e)->ExceptionDescribe(e); (*e)->ExceptionClear(e); } }

static void on_video(void *c, raop_ntp_t *ntp, video_decode_struct *d) {
    JNIEnv *e = env();
    if (!e || d->data_len <= 0 || d->is_h265) return;
    jbyteArray a = (*e)->NewByteArray(e, d->data_len);
    if (!a) { (*e)->ExceptionClear(e); return; }
    (*e)->SetByteArrayRegion(e, a, 0, d->data_len, (jbyte *) d->data);
    (*e)->CallStaticVoidMethod(e, cls, mVideo, ((rx_t *) c)->slot, a);
    (*e)->DeleteLocalRef(e, a);
    done(e);
}
static void call(void *c, jmethodID m) {
    JNIEnv *e = env();
    if (!e) return;
    (*e)->CallStaticVoidMethod(e, cls, m, ((rx_t *) c)->slot);
    done(e);
}
static void on_client(void *c, char *id, char *model, char *name, bool *admit) {
    *admit = true;
    JNIEnv *e = env();
    if (!e) return;
    const char *n = name ? name : "";
    jsize len = (jsize) strlen(n);
    jbyteArray a = (*e)->NewByteArray(e, len); // байти, бо емодзі в іменах ламають NewStringUTF
    if (!a) { (*e)->ExceptionClear(e); return; }
    (*e)->SetByteArrayRegion(e, a, 0, len, (const jbyte *) n);
    (*e)->CallStaticVoidMethod(e, cls, mClient, ((rx_t *) c)->slot, a);
    (*e)->DeleteLocalRef(e, a);
    done(e);
}
static void on_reset(void *c, reset_type_t t) { if (t != RESET_TYPE_ON_VIDEO_PLAY) call(c, mStop); }
static void on_lost(void *c, int reason) { call(c, mLost); }
static void on_audio(void *c, raop_ntp_t *n, audio_decode_struct *d) {}
static int on_size(void *c, video_codec_t codec, unsigned short a, unsigned short b, unsigned short x,
                   unsigned short y, unsigned short w, unsigned short h) { return codec == VIDEO_CODEC_H265 ? -1 : 0; }
static void nop(void *c) {}
static time_t now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec; }
static void on_beat(void *c) { ((rx_t *) c)->beat = now(); }
static double get_volume(void *c) { return ((rx_t *) c)->volume; }
static void set_volume(void *c, float v) { ((rx_t *) c)->volume = v; }
static void on_log(void *c, int level, const char *msg) {
    __android_log_write(level <= LOGGER_ERR ? ANDROID_LOG_ERROR : ANDROID_LOG_INFO, TAG, msg);
}

static void destroy(rx_t *r) {
    if (r->dnssd) dnssd_unregister(r->dnssd);
    if (r->raop) raop_destroy(r->raop);
    if (r->dnssd) dnssd_destroy(r->dnssd);
    free(r);
}

static jlong start(JNIEnv *e, jclass k, jint slot, jstring jname, jbyteArray jmac, jstring jkey, jstring jhost, jint w, jint h) {
    char mac[6], macs[18];
    (*e)->GetByteArrayRegion(e, jmac, 0, 6, (jbyte *) mac);
    snprintf(macs, sizeof macs, "%02X:%02X:%02X:%02X:%02X:%02X", (unsigned char) mac[0], (unsigned char) mac[1],
             (unsigned char) mac[2], (unsigned char) mac[3], (unsigned char) mac[4], (unsigned char) mac[5]);
    const char *name = (*e)->GetStringUTFChars(e, jname, 0), *file = (*e)->GetStringUTFChars(e, jkey, 0),
               *host = (*e)->GetStringUTFChars(e, jhost, 0);
    snprintf(screenmix_host, sizeof screenmix_host, "%s", host);

    rx_t *r = calloc(1, sizeof *r);
    r->slot = slot;
    raop_callbacks_t cb;
    memset(&cb, 0, sizeof cb);
    cb.cls = r;
    cb.audio_process = on_audio; cb.video_process = on_video;
    cb.video_pause = nop; cb.video_resume = nop; cb.conn_feedback = on_beat;
    cb.conn_reset = on_lost; cb.video_reset = on_reset; cb.video_set_codec_and_size = on_size;
    cb.audio_set_client_volume = get_volume; cb.audio_set_volume = set_volume;
    cb.report_client_request = on_client;

    int err = 0, ok = 0;
    unsigned short zero[3] = {0}, port = 0;
    r->raop = raop_init(&cb);
    if (r->raop) {
        raop_set_log_callback(r->raop, on_log, NULL);
        raop_set_log_level(r->raop, LOGGER_INFO);
        if (raop_init2(r->raop, 0, macs, file) == 0) {
            raop_set_plist(r->raop, "width", w);
            raop_set_plist(r->raop, "height", h);
            raop_set_plist(r->raop, "maxFPS", 30);
            raop_set_tcp_ports(r->raop, zero);
            raop_set_udp_ports(r->raop, zero);
            if (raop_start_httpd(r->raop, &port) >= 0) {
                raop_set_port(r->raop, port);
                r->dnssd = dnssd_init(name, (int) strlen(name), mac, 6, 0, &err);
                if (r->dnssd && !err) {
                    raop_set_dnssd(r->raop, r->dnssd);
                    // ті самі можливості, що вмикає UxPlay для дзеркалення H.264
                    static const char on[] = {1, 2, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 25, 27, 28, 30};
                    for (int b = 0; b < 64; b++) dnssd_set_airplay_features(r->dnssd, b, memchr(on, b, sizeof on) != NULL);
                    ok = dnssd_register_raop(r->dnssd, port) == 0 && dnssd_register_airplay(r->dnssd, port) == 0;
                }
            }
        } else { free(r->raop); r->raop = NULL; }
    }
    __android_log_print(ANDROID_LOG_INFO, TAG, "%s port=%d ok=%d err=%d", name, port, ok, err);
    (*e)->ReleaseStringUTFChars(e, jname, name);
    (*e)->ReleaseStringUTFChars(e, jkey, file);
    (*e)->ReleaseStringUTFChars(e, jhost, host);
    if (!ok) { destroy(r); return 0; }
    return (jlong) (intptr_t) r;
}
// скільки секунд тому телефон востаннє озивався; -1, якщо ще ні разу
static jint idle(JNIEnv *e, jclass k, jlong p) {
    time_t b = ((rx_t *) (intptr_t) p)->beat;
    return b ? (jint) (now() - b) : -1;
}
static void stop(JNIEnv *e, jclass k, jlong p) { if (p) destroy((rx_t *) (intptr_t) p); }

JNIEXPORT jint JNI_OnLoad(JavaVM *v, void *x) {
    vm = v;
    JNIEnv *e;
    if ((*v)->GetEnv(v, (void **) &e, JNI_VERSION_1_6)) return -1;
    pthread_key_create(&key, detach);
    cls = (*e)->NewGlobalRef(e, (*e)->FindClass(e, "ch/kul3d/screenmix/AirPlay"));
    mVideo = (*e)->GetStaticMethodID(e, cls, "onVideo", "(I[B)V");
    mClient = (*e)->GetStaticMethodID(e, cls, "onClient", "(I[B)V");
    mStop = (*e)->GetStaticMethodID(e, cls, "onStop", "(I)V");
    mLost = (*e)->GetStaticMethodID(e, cls, "onLost", "(I)V");
    JNINativeMethod m[] = {
        {"start", "(ILjava/lang/String;[BLjava/lang/String;Ljava/lang/String;II)J", start},
        {"idle", "(J)I", idle},
        {"stop", "(J)V", stop}};
    return (*e)->RegisterNatives(e, cls, m, 3) ? -1 : JNI_VERSION_1_6;
}
