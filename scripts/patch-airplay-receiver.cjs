const fs = require('node:fs')
const path = require('node:path')

const root = process.argv[2]
if (!root) throw new Error('Pass the directory containing the pinned UxPlay source')

const servicePath = path.join(root, 'uxplay.cpp')
const rendererPath = path.join(root, 'renderers', 'video_renderer.c')
const audioPath = path.join(root, 'renderers', 'audio_renderer.c')
const audioHeaderPath = path.join(root, 'renderers', 'audio_renderer.h')
const raopPath = path.join(root, 'lib', 'raop.c')
const handlersPath = path.join(root, 'lib', 'raop_handlers.h')
const pairingPath = path.join(root, 'lib', 'pairing.c')
const pairingHeaderPath = path.join(root, 'lib', 'pairing.h')
const read = file => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
function replace(source, from, to) {
  const start = source.indexOf(from)
  if (start < 0 || source.indexOf(from, start + from.length) >= 0) {
    throw new Error('UxPlay source does not match the pinned revision: ' + from.split('\n')[0])
  }
  return source.slice(0, start) + to + source.slice(start + from.length)
}

let service = read(servicePath)
service = replace(service, 'static void cleanup();\n\n#ifdef _WIN32',
  `static void cleanup();

#ifdef _WIN32
#include "eclipse-airplay-window-host.h"

static void eclipse_airplay_volume_command(const char *value) {
    if (!value || !g_ascii_isdigit(*value)) return;
    char *end;
    const guint64 percent = g_ascii_strtoull(value, &end, 10);
    if (percent > 100 || (*end && strcmp(end, "\\n"))) return;
    eclipse_audio_renderer_set_volume_percent((unsigned int) percent);
    fprintf(stdout, "ECLIPSE_AIRPLAY volume %u\\n", (unsigned int) percent);
    fflush(stdout);
}`)
service = replace(service,
  '    /* initialise Windows kernel qpc frequency for recv timestamping */',
  `    if (g_getenv("ECLIPSE_AIRPLAY_PIPE")) {
        if (!eclipse_airplay_create_video_host()) {
            fprintf(stdout, "ECLIPSE_AIRPLAY error media\\n");
            fflush(stdout);
            return 1;
        }
        eclipse_airplay_volume_command(g_getenv("ECLIPSE_AIRPLAY_VOLUME"));
        GThread *parent = g_thread_new("eclipse-parent", [](gpointer) -> gpointer {
            char command[32];
            while (fgets(command, sizeof(command), stdin)) {
                if (g_str_has_prefix(command, "volume ")) eclipse_airplay_volume_command(command + 7);
                else eclipse_airplay_video_command(command);
            }
            g_timeout_add(20, [](gpointer data) -> gboolean {
                return gmainloop ? handle_signal(data) : G_SOURCE_CONTINUE;
            }, NULL);
            // Keep the helper from outliving Eclipse even if media teardown stalls.
            Sleep(3000);
            ExitProcess(1);
            return NULL;
        }, NULL);
        g_thread_unref(parent);
    }
    /* initialise Windows kernel qpc frequency for recv timestamping */`)
service = replace(service,
  'extern "C" void display_pin(void *cls, char *pin) {',
  `extern "C" void display_pin(void *cls, char *pin) {
    if (pin && strlen(pin) == 4 && strspn(pin, "0123456789") == 4) {
        fprintf(stdout, "ECLIPSE_AIRPLAY pin %s\\n", pin);
        fflush(stdout);
    }`)
service = replace(service,
  '    if (!gstreamer_init()) {',
  `    if (!gstreamer_init()) {
        fprintf(stdout, "ECLIPSE_AIRPLAY error media\\n");
        fflush(stdout);`)
service = replace(service,
  `    if (register_dnssd()) {
        stop_raop_server();`,
  `    if (register_dnssd()) {
        fprintf(stdout, "ECLIPSE_AIRPLAY error discovery\\n");
        fflush(stdout);
        stop_raop_server();`)
service = replace(service, '    reconnect:',
  `    fprintf(stdout, "ECLIPSE_AIRPLAY ready\\n");
    fflush(stdout);
    reconnect:`)
service = replace(service,
  '    if (open_connections == 0) {\n        remote_clock_offset = 0;',
  `    if (open_connections == 0) {
        fprintf(stdout, "ECLIPSE_AIRPLAY waiting\\n");
        fflush(stdout);
        remote_clock_offset = 0;`)
service = replace(service,
  '    case RESET_TYPE_RTP_SHUTDOWN:',
  `    case RESET_TYPE_RTP_SHUTDOWN:
        fprintf(stdout, "ECLIPSE_AIRPLAY waiting\\n");
        fflush(stdout);`)

const audioHeader = replace(read(audioHeaderPath), 'void audio_renderer_set_volume(double volume);',
  'void audio_renderer_set_volume(double volume);\nvoid eclipse_audio_renderer_set_volume_percent(unsigned int percent);')
let audio = replace(read(audioPath), 'static gdouble volume_level = 1.0;',
  `static gdouble volume_level = 1.0;
static unsigned int eclipse_volume_percent = 100;
static GMutex volume_mutex;
/* Borrowed while the corresponding renderer owns its volume element. */
static GstElement *volume_elements[NFORMATS];

static void apply_volume_locked(void) {
    const gdouble gain = volume_level * (eclipse_volume_percent / 100.0);
    for (int i = 0; i < NFORMATS; i++) {
        if (volume_elements[i]) g_object_set(volume_elements[i], "volume", gain, NULL);
    }
}`)
audio = replace(audio,
  '        if (renderer_type[i]->volume) {\n            g_object_set(renderer_type[i]->volume, "volume", volume_level, NULL);\n        }',
  `        g_mutex_lock(&volume_mutex);
        volume_elements[i] = renderer_type[i]->volume;
        apply_volume_locked();
        g_mutex_unlock(&volume_mutex);`)
audio = replace(audio,
  `void audio_renderer_set_volume(double volume) {
    if (!renderer) {
       return;
    }
    volume = (volume > 10.0) ? 10.0 : volume;
    volume = (volume < 0.0) ? 0.0 : volume;
    volume_level = (gdouble) volume;
    for (int i = 0; i < NFORMATS; i++) {
        if (renderer_type[i] && renderer_type[i]->volume) {
            g_object_set(renderer_type[i]->volume, "volume", volume_level, NULL);
        }
    }
}`,
  `void audio_renderer_set_volume(double volume) {
    g_mutex_lock(&volume_mutex);
    volume_level = CLAMP(volume, 0.0, 10.0);
    apply_volume_locked();
    g_mutex_unlock(&volume_mutex);
}

void eclipse_audio_renderer_set_volume_percent(unsigned int percent) {
    g_mutex_lock(&volume_mutex);
    eclipse_volume_percent = MIN(percent, 100);
    apply_volume_locked();
    g_mutex_unlock(&volume_mutex);
}`)
audio = replace(audio, '        gst_object_unref (renderer_type[i]->volume);',
  `        g_mutex_lock(&volume_mutex);
        volume_elements[i] = NULL;
        g_mutex_unlock(&volume_mutex);
        gst_object_unref (renderer_type[i]->volume);`)

let renderer = read(rendererPath)
renderer = replace(renderer,
  '                g_string_append(launch, videosink);\n                g_string_append(launch, " name=");',
  `                if (g_getenv("ECLIPSE_AIRPLAY_LOW_LATENCY") && !jpeg_pipeline) {
                    g_string_append(launch, "queue max-size-buffers=2 max-size-time=0 max-size-bytes=0 leaky=downstream ! ");
                }
                g_string_append(launch, videosink);
                g_string_append(launch, " name=");`)
renderer = replace(renderer, '#include <gst/gst.h>',
  `#include <stdio.h>
#include <gst/gst.h>

typedef struct {
    gboolean hevc;
    gint64 started;
    guint frames;
} eclipse_video_metrics;

static GstPadProbeReturn eclipse_video_sample(GstPad *pad, GstPadProbeInfo *probe, gpointer state) {
    eclipse_video_metrics *metrics = state;
    if (GST_PAD_PROBE_INFO_TYPE(probe) & GST_PAD_PROBE_TYPE_EVENT_DOWNSTREAM) {
        GstEvent *event = GST_PAD_PROBE_INFO_EVENT(probe);
        if (GST_EVENT_TYPE(event) == GST_EVENT_CAPS) {
            GstCaps *caps = NULL;
            gst_event_parse_caps(event, &caps);
            if (caps && gst_caps_get_size(caps)) {
                const GstStructure *format = gst_caps_get_structure(caps, 0);
                gint width, height;
                if (gst_structure_get_int(format, "width", &width) && gst_structure_get_int(format, "height", &height)) {
                    fprintf(stdout, "ECLIPSE_AIRPLAY format %d %d %s\\n", width, height, metrics->hevc ? "HEVC" : "H.264");
                    fflush(stdout);
                }
            }
        }
    } else {
        const gint64 now = g_get_monotonic_time();
        if (!metrics->started) {
            metrics->started = now;
            fprintf(stdout, "ECLIPSE_AIRPLAY streaming\\n");
            fflush(stdout);
        } else {
            metrics->frames++;
            const gint64 elapsed = now - metrics->started;
            if (elapsed >= G_USEC_PER_SEC) {
                const guint fps = (guint) ((metrics->frames * (gint64) G_USEC_PER_SEC + elapsed / 2) / elapsed);
                fprintf(stdout, "ECLIPSE_AIRPLAY fps %u\\n", fps);
                fflush(stdout);
                metrics->frames = 0;
                metrics->started = now;
            }
        }
    }
    return GST_PAD_PROBE_OK;
}`)
renderer = replace(renderer, '            g_assert (renderer_type[i]->pipeline);\n            GstClock *clock',
  `            g_assert (renderer_type[i]->pipeline);
            if (!rtp && !jpeg_pipeline) {
                gchar *name = g_strdup_printf("%s_%s", videosink, renderer_type[i]->codec);
                GstElement *sink = gst_bin_get_by_name(GST_BIN(renderer_type[i]->pipeline), name);
                g_free(name);
                if (sink) {
                    GstPad *pad = gst_element_get_static_pad(sink, "sink");
                    if (pad) {
                        eclipse_video_metrics *metrics = g_new0(eclipse_video_metrics, 1);
                        metrics->hevc = !strcmp(renderer_type[i]->codec, h265);
                        gst_pad_add_probe(pad, GST_PAD_PROBE_TYPE_BUFFER | GST_PAD_PROBE_TYPE_EVENT_DOWNSTREAM,
                                          eclipse_video_sample, metrics, g_free);
                        gst_object_unref(pad);
                    }
                    gst_object_unref(sink);
                }
            }
            GstClock *clock`)
renderer = replace(renderer, '            closed_window = TRUE;\n        }\n        if (!hls_video',
  `            closed_window = TRUE;
            fprintf(stdout, "ECLIPSE_AIRPLAY closed\\n");
            fflush(stdout);
        } else if (!hls_video) {
            fprintf(stdout, "ECLIPSE_AIRPLAY error media\\n");
            fflush(stdout);
        }
        if (!hls_video`)

const raop = replace(read(raopPath), '    bool authenticated;\n',
  '    bool authenticated;\n    bool pin_key_allowed;\n')
const pairingHeader = replace(read(pairingHeaderPath), 'void get_pairing_session_client_data(',
  'bool pairing_session_matches_pin_key(const pairing_session_t *session, const unsigned char *peer_key);\nvoid get_pairing_session_client_data(')
let pairing = replace(read(pairingPath), 'void get_pairing_session_client_data(',
  `bool pairing_session_matches_pin_key(const pairing_session_t *session, const unsigned char *peer_key) {
    return session->pair_setup && memcmp(session->client_pk, peer_key, ED25519_KEY_SIZE) == 0;
}

void get_pairing_session_client_data(`)
pairing = replace(pairing,
  `    if (session->pair_setup) {
      *client_pk64 = (char *) calloc(len64, sizeof(char));
        pk_to_base64(session->client_pk, ED25519_KEY_SIZE, *client_pk64, len64);
    } else {
        *client_pk64 = NULL;
    }`,
  `    *client_pk64 = NULL;
    if (!session->pair_setup || session->status != STATUS_FINISHED) return;
    unsigned char verified_key[ED25519_KEY_SIZE];
    ed25519_key_get_raw(verified_key, session->ed_theirs);
    if (!pairing_session_matches_pin_key(session, verified_key)) return;
    *client_pk64 = (char *) calloc(len64, sizeof(char));
    if (*client_pk64) {
        pk_to_base64(verified_key, ED25519_KEY_SIZE, *client_pk64, len64);
        session->pair_setup = false;
    }`)

// PIN pairing grants access once the same key completes Pair Verify. The upstream
// password callback uses a PIN sentinel that must never enter HTTP Digest auth.
let handlers = replace(read(handlersPath), '    bool register_check = false;  \n', '')
handlers = replace(handlers, '            register_check = true;\n', '')
handlers = replace(handlers,
  '    case 1:\n        if (datalen != 4 + X25519_KEY_SIZE + ED25519_KEY_SIZE) {',
  `    case 1: {
        if (raop->use_pin) {
            conn->authenticated = false;
            conn->pin_key_allowed = false;
        }
        if (datalen != 4 + X25519_KEY_SIZE + ED25519_KEY_SIZE) {`)
handlers = replace(handlers, '        /* We can fall through these errors, the result will just be garbage... */',
  `        if (raop->use_pin) {
            const unsigned char *peer_key = data + 4 + X25519_KEY_SIZE;
            conn->pin_key_allowed = pairing_session_matches_pin_key(conn->session, peer_key);
            if (!conn->pin_key_allowed && raop->callbacks.check_register) {
                char *pk64 = NULL;
                ed25519_pk_to_base64(peer_key, &pk64);
                conn->pin_key_allowed = pk64 && raop->callbacks.check_register(raop->callbacks.cls, pk64);
                free(pk64);
            }
            if (!conn->pin_key_allowed) return;
        }`)
for (const message of ['Error initializing pair-verify handshake', 'Error getting ECDH public key', 'Error getting ED25519 signature']) {
  const line = `            logger_log(raop->logger, LOGGER_ERR, "${message}");`
  handlers = replace(handlers, line, `${line}\n            conn->pin_key_allowed = false;\n            http_response_set_disconnect(response, 1);\n            return;`)
}
handlers = replace(handlers,
  `        if (register_check) {
            bool registered_client = true;
            if (raop->callbacks.check_register) {
                const unsigned char *pk = data + 4 + X25519_KEY_SIZE;
                char *pk64 = NULL;
                ed25519_pk_to_base64(pk, &pk64);
                registered_client = raop->callbacks.check_register(raop->callbacks.cls, pk64);
                free (pk64);
            }

            if (!registered_client) {
                return;
            }
        }
`, '')
handlers = replace(handlers,
  '        break;\n    case 0:\n        logger_log(raop->logger, LOGGER_DEBUG, "2nd pair-verify step: checking signature");',
  `        break;
    }
    case 0:
        if (raop->use_pin && !conn->pin_key_allowed) return;
        logger_log(raop->logger, LOGGER_DEBUG, "2nd pair-verify step: checking signature");`)
handlers = replace(handlers, '            logger_log(raop->logger, LOGGER_ERR, "Incorrect pair-verify signature");',
  `            if (raop->use_pin) conn->authenticated = false;
            logger_log(raop->logger, LOGGER_ERR, "Incorrect pair-verify signature");`)
handlers = replace(handlers, '        logger_log(raop->logger, LOGGER_DEBUG, "pair-verify: signature is verified");',
  `        if (raop->use_pin) conn->authenticated = true;
        logger_log(raop->logger, LOGGER_DEBUG, "pair-verify: signature is verified");`)
handlers = replace(handlers, '    /* RFC2617 Digest authentication (md5 hash) of uxplay client-access password, if set */',
  `    if (raop->use_pin) {
        if (conn->authenticated) return true;
        http_response_init(response, "RTSP/1.0", 401, "Unauthorized");
        return false;
    }

    /* RFC2617 Digest authentication (md5 hash) of uxplay client-access password, if set */`)
handlers = replace(handlers,
  `            if (client_pk && !strcmp(deviceID, client_device_id)) { 
                raop->callbacks.register_client(raop->callbacks.cls, client_device_id, client_pk, name); 
                free (client_pk);
            }`,
  `            if (client_pk) {
                raop->callbacks.register_client(raop->callbacks.cls, deviceID, client_pk, name);
                free(client_pk);
            }`)

fs.writeFileSync(servicePath, service)
fs.writeFileSync(rendererPath, renderer)
fs.writeFileSync(audioPath, audio)
fs.writeFileSync(audioHeaderPath, audioHeader)
fs.writeFileSync(raopPath, raop)
fs.writeFileSync(handlersPath, handlers)
fs.writeFileSync(pairingPath, pairing)
fs.writeFileSync(pairingHeaderPath, pairingHeader)
fs.copyFileSync(path.join(__dirname, 'airplay-window-host.h'), path.join(root, 'eclipse-airplay-window-host.h'))
