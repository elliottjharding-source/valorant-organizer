FROM node:20-alpine
WORKDIR /app
COPY server.js discord.js veto.js tracker.js graphics.js promo.js package.json ./
COPY public ./public
ENV PORT=3000 DATA_DIR=/data
VOLUME /data
EXPOSE 3000
USER node
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://localhost:3000/healthz || exit 1
CMD ["node", "server.js"]
