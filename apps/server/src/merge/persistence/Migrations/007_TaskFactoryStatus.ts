import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

/** The ESM Pro software factory's last report for the task, as `WorkTaskFactoryStatus` JSON. */
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE projection_tasks ADD COLUMN factory_status_json TEXT`;
});
