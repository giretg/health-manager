# Egészség-wiki felhős szerver (Google Cloud Run)
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build:cloud

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/dist/cloud.mjs ./cloud.mjs
USER node
EXPOSE 8080
CMD ["node", "cloud.mjs"]
