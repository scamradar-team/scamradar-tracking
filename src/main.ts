import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

/** Arranca tracking como contexto de aplicación (sin servidor HTTP ni puertos abiertos). */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule);
  app.enableShutdownHooks();
}

bootstrap().catch((err: Error) => {
  new Logger('Arranque').error(`No se pudo iniciar scamradar-tracking: ${err.message}`);
  process.exit(1);
});
