import { isIndependentDevTarget, independentDevSimulationEnabled } from './independent-dev';
/** Simulation is limited to tests, development, or the isolated XTRA-CASH UAT API project. */
export function isSimulationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isIndependentDevTarget(env)) return independentDevSimulationEnabled(env);
  if (env.NODE_ENV === 'production') {
    return env.XTRA_ENVIRONMENT === 'uat' && env.VERCEL_PROJECT_NAME === 'xtra-cash-uat-api' && env.ENABLE_SIMULATION === 'true';
  }
  return env.NODE_ENV === 'test' || env.ENABLE_SIMULATION === 'true';
}

