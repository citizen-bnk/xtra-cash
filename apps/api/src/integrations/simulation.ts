/** Simulation is limited to tests and explicitly opted-in non-production runtimes. */
export function isSimulationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV === 'production') return false;
  return env.NODE_ENV === 'test' || env.ENABLE_SIMULATION === 'true';
}
