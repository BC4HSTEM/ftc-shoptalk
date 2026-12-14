import { describe, expect, it } from 'vitest';
import { proxiedUrl, upstreamFor } from '../src/shared/modelproxy';

describe('model proxy allow-list', () => {
  it('passes through Whisper model files', () => {
    expect(upstreamFor('hf/onnx-community/whisper-base.en/resolve/main/config.json')).toBe('https://huggingface.co/onnx-community/whisper-base.en/resolve/main/config.json');
    expect(upstreamFor('hf/onnx-community/whisper-base.en/resolve/main/onnx/encoder_model_quantized.onnx')).toMatch(/encoder_model_quantized\.onnx$/);
  });
  it('passes through the ONNX runtime engine', () => {
    expect(upstreamFor('npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/ort-wasm-simd-threaded.asyncify.wasm')).toBe(
      'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/ort-wasm-simd-threaded.asyncify.wasm',
    );
  });
  it('refuses everything else', () => {
    for (const bad of [
      'hf/someone/whisper-base.en/resolve/main/config.json',
      'hf/onnx-community/llama/resolve/main/config.json',
      'hf/onnx-community/whisper-base.en/resolve/main/../../x',
      'npm/left-pad@1.0.0/index.js',
      'npm/onnxruntime-web@1/dist/../../x.wasm',
      'other/https://evil.example',
    ]) expect(upstreamFor(bad)).toBeNull();
  });
  it('maps upstream addresses to ShopTalk and back', () => {
    const up = 'https://huggingface.co/onnx-community/whisper-base.en/resolve/main/tokenizer.json';
    const local = proxiedUrl(up, 'https://shop.example');
    expect(local).toBe('https://shop.example/api/models/hf/onnx-community/whisper-base.en/resolve/main/tokenizer.json');
    expect(upstreamFor(local.split('/api/models/')[1])).toBe(up);
    expect(proxiedUrl('https://elsewhere.example/x', 'https://shop.example')).toBe('https://elsewhere.example/x');
  });
});
