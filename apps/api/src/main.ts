import { ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import "reflect-metadata";
import { AppModule } from "./app.module";
import { PushDeliveryService } from "./push/push-delivery.service";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  const config = app.get(ConfigService);
  const originValue = config.get<string>("WEB_ORIGIN", "http://localhost:5173");
  const origins = originValue
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const configuredPort = config.get<string>("PORT") ?? config.get<string>("API_PORT", "3000");
  const port = Number.parseInt(configuredPort, 10);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT sau API_PORT trebuie sa fie un numar intre 1 si 65535.");
  }

  app.setGlobalPrefix("api/v1");
  app.enableCors({
    credentials: true,
    origin: origins.length === 1 ? origins[0] : origins,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      forbidNonWhitelisted: true,
      transform: true,
      whitelist: true,
    }),
  );

  await app.listen(port, "0.0.0.0");
  app.get(PushDeliveryService).startAfterListen();
}

void bootstrap();
