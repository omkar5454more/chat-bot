// Downloads the Kokoro voice model (and the voices the app offers) into MODELS_DIR at image build time.
const { env } = await import('@huggingface/transformers');
env.cacheDir = process.env.MODELS_DIR || './data/models';
const { KokoroTTS } = await import('kokoro-js');
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: process.env.LOCAL_TTS_DTYPE || 'fp32', device: 'cpu' });
for (const v of ['af_heart', 'am_michael']) await tts.generate('Hello.', { voice: v });
console.log('voice model ready in', env.cacheDir);
