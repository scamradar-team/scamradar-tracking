-- Vincula cada respuesta procesada con su operación y contenido.
ALTER TABLE "processed_requests" ADD COLUMN "fingerprint" VARCHAR(64);
