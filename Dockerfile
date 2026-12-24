FROM node:24-bookworm-slim AS ui
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY index.html tsconfig.json vite.config.ts ./
COPY client client
COPY public public
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /app
COPY server/FleetLive.csproj server/packages.lock.json ./server/
RUN dotnet restore server --locked-mode
COPY server ./server
COPY --from=ui /app/server/wwwroot ./server/wwwroot
RUN dotnet publish server -c Release --no-restore -o /release /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:11.0
WORKDIR /app
COPY --from=build /release .
USER $APP_UID
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
ENTRYPOINT ["dotnet","FleetLive.dll"]

