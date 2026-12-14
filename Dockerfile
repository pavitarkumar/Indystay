# Production Dockerfile for IndiStay Backend
FROM node:20-alpine AS runner

WORKDIR /app

# Install dependencies cleanly without lockfile arborist conflicts
COPY package.json ./
RUN npm install --legacy-peer-deps

# Copy application files
COPY . .

ENV NODE_ENV=production
ENV PORT=10000

EXPOSE 10000

CMD ["npm", "run", "start:backend"]
