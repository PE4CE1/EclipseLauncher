#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstring>
#include "third_party/signalsmith/signalsmith-stretch.h"

// Minimal VST2 effect ABI used by Equalizer APO. The processor is mono so the
// host can instantiate it independently for each channel of a capture device.
struct Effect;
using Word = std::intptr_t;
using Dispatch = Word (*)(Effect*, int, int, Word, void*, float);
using Process = void (*)(Effect*, float**, float**, int);
struct Effect {
    int magic;
    Dispatch dispatch;
    Process legacyProcess;
    void (*setParameter)(Effect*, int, float);
    float (*getParameter)(Effect*, int);
    int programs, parameters, inputs, outputs, flags;
    Word reserved[2];
    int initialDelay, realQualities, offlineQualities;
    float ioRatio;
    void* state;
    void* hostData;
    int id, version;
    Process processReplacing;
    void (*processDoubleReplacing)(Effect*, double**, double**, int);
    char padding[56];
};
static_assert(sizeof(Effect) == 192, "Unexpected VST ABI layout");

namespace {
enum DispatchCode {
    Close = 1, ProgramName = 5, ParameterUnit = 6, ParameterDisplay = 7,
    ParameterName = 8, SampleRate = 10, Active = 12, Category = 35,
    EffectName = 45, VendorName = 47, ProductName = 48, VendorVersion = 49, ApiVersion = 58,
};

enum class Preset { Radio, Female, Male, Baby };

class RadioVoice {
public:
    void prepare(float rate) {
        highCoefficient = coefficient(480.f, rate);
        lowCoefficient = coefficient(2150.f, rate);
        speakerCoefficient = coefficient(3100.f, rate);
        attack = coefficient(115.f, rate);
        release = coefficient(5.f, rate);
        sampleClockStep = 6100.f / rate;
        burstLength = static_cast<int>(rate * .017f);
        reset();
    }

    void reset() {
        dc = low = upper = speaker = held = envelope = noiseHistory = 0.f;
        sampleClock = 1.f;
        burst = 0;
        transmitting = false;
    }

    float process(float input) {
        dc += highCoefficient * (input - dc);
        low += lowCoefficient * (input - dc - low);
        upper += lowCoefficient * (low - upper);
        const float level = std::abs(input - dc);
        envelope += (level > envelope ? attack : release) * (level - envelope);
        const bool onAir = envelope > (transmitting ? .0035f : .008f);
        if (transmitting != onAir) {
            burst = burstLength;
            transmitting = onAir;
        }

        // Simulate a heavily driven handheld mic, a coarse radio channel and a small speaker.
        sampleClock += sampleClockStep;
        if (sampleClock >= 1.f) {
            sampleClock -= 1.f;
            const float clipped = std::clamp(upper * 5.5f, -.54f, .54f);
            held = std::round(clipped * 24.f) / 24.f;
        }
        if (!transmitting && !burst) {
            speaker = 0.f;
            return 0.f;
        }
        const float white = nextNoise();
        const float hiss = white - .55f * noiseHistory;
        noiseHistory = white;
        const float squelch = burst > 0 ? .075f * static_cast<float>(burst--) / burstLength : 0.f;
        const float signal = (transmitting ? held + .022f * hiss : 0.f) + squelch * hiss;
        speaker += speakerCoefficient * (signal - speaker);
        return .70f * speaker;
    }

private:
    static float coefficient(float cutoff, float rate) { return 1.f - std::exp(-6.2831853f * cutoff / rate); }

    float nextNoise() {
        random ^= random << 13;
        random ^= random >> 17;
        random ^= random << 5;
        return static_cast<float>(random >> 8) / 8388608.f - 1.f;
    }

    std::uint32_t random = 0xa712f26du;
    float highCoefficient, lowCoefficient, speakerCoefficient, attack, release, sampleClockStep;
    float dc, low, upper, speaker, held, envelope, noiseHistory, sampleClock;
    int burstLength, burst;
    bool transmitting;
};

class VoiceEffect {
public:
    VoiceEffect(Dispatch dispatch, Process process, decltype(Effect::setParameter) set, decltype(Effect::getParameter) get)
        : effect{0x56737450, dispatch, process, set, get, 1, 1, 1, 1, 1 << 4,
                 {}, 0, 0, 0, 1.f, this, nullptr, 0x45635631, 1200, process, nullptr, {}} {
        prepare(48000.f);
    }

    void prepare(float rate) {
        sampleRate = std::isfinite(rate) ? std::clamp(rate, 8000.f, 192000.f) : 48000.f;
        radio.prepare(sampleRate);
        stretch.configure(1, static_cast<int>(sampleRate * .040f), static_cast<int>(sampleRate * .008f), true);
        stretch.setFormantBase(160.f / sampleRate);
        dryDelay.resize(static_cast<std::size_t>(std::max(1, stretch.inputLatency() + stretch.outputLatency())));
        const float crossover = std::tan(3.14159265f * std::min(4250.f, .32f * sampleRate) / sampleRate);
        consonantCoefficient = crossover / (1.f + crossover);
        reset();
    }

    void reset() {
        radio.reset();
        stretch.reset();
        resetConsonants();
        activePreset = Preset::Radio;
    }

    void render(const float* input, float* output, int count) {
        const auto selected = preset.load(std::memory_order_relaxed);
        if (selected != activePreset) configurePreset(selected);
        if (selected == Preset::Radio) {
            for (int i = 0; i < count; ++i) output[i] = radio.process(clean(input[i]));
            return;
        }

        // Equalizer APO can supply the same buffer for input and output.
        const float* source[] = { scratch.data() };
        for (int start = 0; start < count;) {
            const int frames = std::min(count - start, static_cast<int>(scratch.size()));
            std::transform(input + start, input + start + frames, scratch.data(), clean);
            float* target[] = { output + start };
            stretch.process(source, frames, target, frames);
            for (int i = 0; i < frames; ++i) output[start + i] = limit(mixConsonants(scratch[i], output[start + i]));
            start += frames;
        }
    }

    Effect effect;
    std::atomic<Preset> preset{Preset::Radio};

private:
    signalsmith::stretch::SignalsmithStretch<float> stretch{77411};
    RadioVoice radio;
    std::array<float, 512> scratch{};
    std::vector<float> dryDelay;
    std::size_t dryIndex = 0;
    Preset activePreset = Preset::Radio;
    float sampleRate, consonantCoefficient, dryLow, shiftedLow;

    static float clean(float input) { return std::isfinite(input) ? std::clamp(input, -2.f, 2.f) : 0.f; }

    static float limit(float input) {
        if (!std::isfinite(input)) return 0.f;
        const float level = std::abs(input);
        if (level <= .86f) return input;
        const float excess = level - .86f;
        return std::copysign(.86f + .14f * excess / (.14f + excess), input);
    }

    void resetConsonants() {
        std::fill(dryDelay.begin(), dryDelay.end(), 0.f);
        dryIndex = 0;
        dryLow = shiftedLow = 0.f;
    }

    float lowBand(float sample, float& history) const {
        const float change = consonantCoefficient * (sample - history);
        const float low = history + change;
        history = low + change;
        return low;
    }

    float mixConsonants(float input, float shifted) {
        const float dry = dryDelay[dryIndex];
        dryDelay[dryIndex] = input;
        if (++dryIndex == dryDelay.size()) dryIndex = 0;
        // Preserve the original sibilants while most vowel energy stays in the pitch-shifted band.
        return lowBand(clean(shifted), shiftedLow) + (dry - lowBand(dry, dryLow));
    }

    void configurePreset(Preset selected) {
        if (selected == Preset::Radio) {
            radio.reset();
        } else {
            if (activePreset == Preset::Radio) {
                stretch.reset();
                resetConsonants();
            }
            const float pitch = selected == Preset::Baby ? 8.f : selected == Preset::Female ? 4.f : -3.5f;
            stretch.setTransposeSemitones(pitch, 3600.f / sampleRate);
            if (selected == Preset::Baby) {
                stretch.setFormantSemitones(0.f, false);
            } else {
                stretch.setFormantSemitones(selected == Preset::Female ? 1.7f : -1.4f, true);
            }
        }
        activePreset = selected;
    }
};

VoiceEffect& state(Effect* effect) { return *static_cast<VoiceEffect*>(effect->state); }

Word copyLabel(void* target, const char* label, std::size_t capacity) {
    if (!target) return 0;
    const auto size = std::min(std::strlen(label), capacity - 1);
    std::memcpy(target, label, size);
    static_cast<char*>(target)[size] = '\0';
    return 1;
}

Word dispatchEffect(Effect* effect, int opcode, int, Word value, void* data, float parameter) {
    auto& voice = state(effect);
    switch (opcode) {
        case Close: delete &voice; return 1;
        case ProgramName: return copyLabel(data, "Voice Effects", 24);
        case ParameterName: return copyLabel(data, "Preset", 8);
        case ParameterUnit: return copyLabel(data, "", 8);
        case ParameterDisplay: {
            constexpr const char* names[] = { "Radio", "Female", "Male", "Baby" };
            return copyLabel(data, names[static_cast<int>(voice.preset.load(std::memory_order_relaxed))], 8);
        }
        case SampleRate: voice.prepare(parameter); return 1;
        case Active: if (value) voice.reset(); return 1;
        case Category: return 1;
        case EffectName: return copyLabel(data, "Eclipse Voice Effects", 32);
        case VendorName: return copyLabel(data, "Eclipse", 64);
        case ProductName: return copyLabel(data, "Eclipse Voice Effects", 64);
        case VendorVersion: return 1200;
        case ApiVersion: return 2400;
        default: return 0;
    }
}

void processEffect(Effect* effect, float** inputs, float** outputs, int count) {
    if (count > 0) state(effect).render(inputs[0], outputs[0], count);
}

void setPreset(Effect* effect, int index, float value) {
    if (index != 0) return;
    const auto selected = value >= .75f ? Preset::Baby : value >= .375f ? Preset::Male : value >= .125f ? Preset::Female : Preset::Radio;
    state(effect).preset.store(selected, std::memory_order_relaxed);
}
float getPreset(Effect* effect, int index) {
    constexpr float values[] = { 0.f, .25f, .5f, 1.f };
    return index == 0 ? values[static_cast<int>(state(effect).preset.load(std::memory_order_relaxed))] : 0.f;
}
}

extern "C" __declspec(dllexport) Effect* VSTPluginMain(Dispatch host) {
    if (!host || host(nullptr, 1, 0, 0, nullptr, 0.f) == 0) return nullptr;
    try {
        auto* voice = new VoiceEffect(dispatchEffect, processEffect, setPreset, getPreset);
        return &voice->effect;
    } catch (...) { return nullptr; }
}
