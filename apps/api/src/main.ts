import { ValidationPipe } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import "reflect-metadata";
import { bootSelected } from "./release/maintenance-server";
import { ReleaseState } from "./release/release-state";

async function bootstrap(): Promise<void> {
  // Read normal environment-file configuration before selecting the boot path;
  // this constructs no AppModule, database provider or delivery worker.
  await ConfigModule.forRoot({isGlobal:true});
  const maintenancePort=Number(process.env.PORT??process.env.API_PORT??"3000");
  if (!Number.isInteger(maintenancePort)||maintenancePort<1||maintenancePort>65535) throw new Error("Invalid API port");
  await bootSelected(process.env.API_RELEASE_MODE,maintenancePort,async()=>{
    const { AppModule } = await import("./app.module.js");
    const { DatabaseService } = await import("./database/database.service.js");
    const { PushDeliveryService } = await import("./push/push-delivery.service.js");
    const { AttachmentProcessingWorker } = await import("./attachments/attachment-processing.worker.js");
    const { AttachmentStagingCleanupWorker } = await import("./attachments/attachment-staging-cleanup.worker.js");
    const app = await NestFactory.create(AppModule);
    const release=new ReleaseState();
    app.get(DatabaseService).attachRelease(release);
    app.get(PushDeliveryService).attachRelease(release);
    app.get(AttachmentProcessingWorker).attachRelease(release);
    app.get(AttachmentStagingCleanupWorker).attachRelease(release);
    app.use(release.admission.bind(release));
    app.useGlobalInterceptors(release);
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

    let shuttingDown=false;
    const shutdown=async()=>{
      if(shuttingDown)return;shuttingDown=true;
      const outcome=await release.drain();
      console.log(JSON.stringify({event:"release_drain",...outcome}));
      if(outcome.status==="COMPLETE") await app.close();
      else {process.exitCode=1;shuttingDown=false;}
    };
    // This coordinator owns signal ordering; do not install competing Nest hooks.
    const onSignal=()=>void shutdown().catch(()=>{console.error("Release shutdown INCOMPLETE.");process.exitCode=1;});
    process.on("SIGTERM",onSignal);
    process.on("SIGINT",onSignal);
    // Startup itself is accepted work: a signal must not close its database
    // while initialization or the first worker cycle is still running.
    try { await release.work(()=>app.listen(port, "0.0.0.0")); }
    catch {
      if((await release.drain()).status==="COMPLETE")await app.close();
      throw new Error("API startup not ready");
    }
    release.serve();
    app.get(PushDeliveryService).startAfterListen();
    return app;
  });
}

void bootstrap().catch(()=>{console.error("API startup failed; release gate CLOSED.");process.exitCode=1;});
