import { optimizeEventSlots, type SlotOptimizationInput } from '../../shared/optimizer/slotOptimizer.js';

export async function handler(input: SlotOptimizationInput) {
  const output = optimizeEventSlots(input);
  return { statusCode: 200, body: JSON.stringify(output) };
}
