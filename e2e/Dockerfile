# End-to-end tests: two real browsers swap a reel over WebRTC, then a third
# plays it from a Jukebox HTTPS-style mirror with the creator offline.
FROM mcr.microsoft.com/playwright:v1.65.2-noble
WORKDIR /e2e
COPY package*.json ./
RUN npm ci --no-audit --no-fund
# Google Chrome (not Chromium) so H.264/AAC MP4s decode like they do for real users.
RUN npx playwright install --with-deps chrome
COPY . .
CMD ["npm", "test"]
