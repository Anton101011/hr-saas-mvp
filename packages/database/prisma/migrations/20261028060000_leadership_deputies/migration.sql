-- A primary or acting duty has one effective position; different deputy positions may coexist.
-- No rows or historical bindings are rewritten.
ALTER TABLE "OrgLeadershipBinding" DROP CONSTRAINT "OrgLeadershipBinding_no_overlap";
ALTER TABLE "OrgLeadershipBinding" ADD CONSTRAINT "OrgLeadershipBinding_primary_acting_no_overlap"
  EXCLUDE USING gist ("tenantId" WITH =, "orgUnitId" WITH =, kind WITH =, tstzrange("validFrom", "validTo", '[)') WITH &&)
  WHERE ("cancelledAt" IS NULL AND kind IN ('PRIMARY', 'ACTING'));
ALTER TABLE "OrgLeadershipBinding" ADD CONSTRAINT "OrgLeadershipBinding_deputy_no_overlap"
  EXCLUDE USING gist ("tenantId" WITH =, "orgUnitId" WITH =, "positionId" WITH =, tstzrange("validFrom", "validTo", '[)') WITH &&)
  WHERE ("cancelledAt" IS NULL AND kind = 'DEPUTY');
