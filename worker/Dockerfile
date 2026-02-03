FROM node:20-alpine

RUN apk add --no-cache docker-cli

WORKDIR /repo

# Copy shared + worker (needed for file:../packages/shared)
COPY packages/shared ./packages/shared
COPY worker ./worker

# Build shared first
WORKDIR /repo/packages/shared
RUN npm ci && npm run build

# Build worker
WORKDIR /repo/worker
RUN npm ci && npm run build

CMD ["npm", "start"]
