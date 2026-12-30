# Chromium on Linux, with a sound file as its microphone. On a Mac, a browser with a pretend microphone still makes macOS ask for the real one.
FROM node:20-bookworm-slim
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends chromium fonts-dejavu-core fonts-liberation >/dev/null && rm -rf /var/lib/apt/lists/*
COPY device.mjs /
ENTRYPOINT ["node", "/device.mjs"]
