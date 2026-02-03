FROM node:20-alpine

WORKDIR /repo

# Copy shared + backend (needed for file:../packages/shared)
COPY packages/shared ./packages/shared
COPY backend ./backend

# Build shared first
WORKDIR /repo/packages/shared
RUN npm ci && npm run build

# Build backend
WORKDIR /repo/backend
RUN npm ci && npm run build

EXPOSE 3000
CMD ["npm", "start"]

