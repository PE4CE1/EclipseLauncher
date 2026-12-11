#define NOMINMAX
#include <windows.h>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <vector>
#include "../electron/native/EclipseVoiceEffects.cpp"

namespace {
constexpr int sampleRate = 48000;
constexpr float tau = 6.283185307f;

Word host(Effect*, int opcode, int, Word, void*, float) { return opcode == 1 ? 2400 : 0; }

std::vector<float> process(Effect* effect, std::vector<float> samples, float preset) {
    effect->setParameter(effect, 0, preset);
    effect->dispatch(effect, SampleRate, 0, 0, nullptr, static_cast<float>(sampleRate));
    effect->dispatch(effect, Active, 0, 1, nullptr, 0);
    for (std::size_t i = 0; i < samples.size(); i += 127) {
        float* block[] = { samples.data() + i };
        effect->processReplacing(effect, block, block, static_cast<int>(std::min<std::size_t>(127, samples.size() - i)));
    }
    return samples;
}

std::vector<float> tone(float hz) {
    std::vector<float> samples(sampleRate);
    for (std::size_t i = 0; i < samples.size(); ++i) samples[i] = .22f * std::sin(tau * hz * i / sampleRate);
    return samples;
}

double rms(const std::vector<float>& input) {
    double energy = 0;
    for (std::size_t i = input.size() / 2; i < input.size(); ++i) energy += input[i] * input[i];
    return std::sqrt(energy / (input.size() / 2));
}

double tonePower(const std::vector<float>& samples, int hz) {
    double inPhase = 0, quadrature = 0;
    for (std::size_t i = 0; i < 8192; ++i) {
        const auto angle = tau * hz * i / sampleRate;
        const auto sample = samples[samples.size() - 8192 + i];
        inPhase += sample * std::cos(angle);
        quadrature += sample * std::sin(angle);
    }
    return inPhase * inPhase + quadrature * quadrature;
}

int strongestPitch(const std::vector<float>& samples) {
    int strongest = 0;
    double peak = 0;
    for (int hz = 280; hz <= 810; hz += 2) {
        const auto power = tonePower(samples, hz);
        if (power > peak) { peak = power; strongest = hz; }
    }
    return strongest;
}

bool bounded(const std::vector<float>& samples) {
    return std::all_of(samples.begin(), samples.end(), [](float v) { return std::isfinite(v) && std::abs(v) <= 1.f; });
}

bool verifySpeech(Effect* effect, const wchar_t* file) {
    std::ifstream input(std::filesystem::path(file), std::ios::binary);
    std::vector<float> speech;
    std::int16_t sample;
    while (input.read(reinterpret_cast<char*>(&sample), sizeof(sample))) speech.push_back(static_cast<float>(sample) / 32768.f);
    if (speech.size() < sampleRate) return false;
    const auto baseline = rms(speech);
    std::printf("Speech RMS original %.4f", baseline);
    for (const float preset : { 0.f, .25f, .5f, 1.f }) {
        const auto output = process(effect, speech, preset);
        const auto level = rms(output);
        std::printf(" / %.4f", level);
        if (!bounded(output) || level < baseline * .25 || level > baseline * 6.) return false;
    }
    std::printf("\n");
    return true;
}
}

int wmain(int argc, wchar_t** argv) {
    if (argc < 2 || argc > 3) return 1;
    auto library = LoadLibraryW(argv[1]);
    if (!library) return 2;
    auto init = reinterpret_cast<Effect* (*)(Dispatch)>(GetProcAddress(library, "VSTPluginMain"));
    auto* effect = init ? init(host) : nullptr;
    if (!effect || effect->magic != 0x56737450 || effect->inputs != 1 || effect->outputs != 1) return 3;

    const auto low = rms(process(effect, tone(90), 0));
    const auto mid = rms(process(effect, tone(980), 0));
    const auto high = rms(process(effect, tone(7100), 0));
    const auto quiet = process(effect, std::vector<float>(sampleRate), 0);
    const auto baby = process(effect, tone(440), 1);
    const auto female = process(effect, tone(440), .25f);
    const auto male = process(effect, tone(440), .5f);
    const int babyPitch = strongestPitch(baby);
    const int femalePitch = strongestPitch(female);
    const int malePitch = strongestPitch(male);
    const auto highSpeech = tone(7200);
    const auto reference = tonePower(highSpeech, 7200);
    double leastClarity = 1.;
    for (const float preset : { .25f, .5f, 1.f }) {
        const auto processed = process(effect, highSpeech, preset);
        leastClarity = std::min(leastClarity, std::sqrt(tonePower(processed, 7200) / reference));
    }
    const bool speechValid = argc == 2 || verifySpeech(effect, argv[2]);
    effect->dispatch(effect, Close, 0, 0, nullptr, 0);
    FreeLibrary(library);
    std::printf("Radio RMS %.4f / %.4f / %.4f. Pitch: baby %d Hz, female %d Hz, male %d Hz.\n", low, mid, high, babyPitch, femalePitch, malePitch);
    std::printf("High-band component retained: %.1f%%\n", leastClarity * 100.);
    if (!(mid > .05 && low < mid * .46 && high < mid * .30 && rms(quiet) == 0.0)) return 4;
    if (std::abs(babyPitch - 698) > 17 || std::abs(femalePitch - 554) > 17 || std::abs(malePitch - 360) > 15) return 5;
    if (!bounded(baby) || !bounded(female) || !bounded(male) || rms(baby) < .025 || rms(female) < .025 || rms(male) < .025) return 6;
    if (leastClarity < .65) return 7;
    return speechValid ? 0 : 8;
}
