import { runSeatingOptimization, type SeatingOptimizationInput } from '../../shared/optimizer/seatingOptimizer.js';

export async function handler(input: SeatingOptimizationInput) {
  const result = runSeatingOptimization(input);
  return { statusCode: 200, body: JSON.stringify(result) };
}
