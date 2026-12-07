FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
# The voice runs on the CPU: skip onnxruntime's GPU (CUDA) download, which 404s and fails the build.
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
RUN npm ci --omit=dev
COPY server ./server
# Bake the free voice model (Kokoro, ~310 MB) into the image, so a new copy of the app can speak right away
# instead of downloading it on every start (hosts like Vercel start fresh copies often).
ENV MODELS_DIR=/app/models
COPY scripts/fetch-voice.mjs ./scripts/fetch-voice.mjs
RUN node scripts/fetch-voice.mjs
COPY public ./public
ENV NODE_ENV=production DATA_DIR=/data PORT=3000
VOLUME /data
EXPOSE 3000
HEALTHCHECK CMD node -e "fetch('http://localhost:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.js"]
