-- length(btrim(NULL)) is NULL, which a CHECK accepts: a REP-C clock could be saved without its serial number.
ALTER TABLE "TimeClock" DROP CONSTRAINT "TimeClock_rep_c_serial";
ALTER TABLE "TimeClock" ADD CONSTRAINT "TimeClock_rep_c_serial" CHECK ("kind" = 'REP_P' OR ("serialNumber" IS NOT NULL AND length(btrim("serialNumber")) > 0));
