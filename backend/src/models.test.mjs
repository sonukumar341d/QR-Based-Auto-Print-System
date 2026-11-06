import { describe, expect, it } from 'vitest';
import models from './models.js';

describe('shared model exports', () => {
  it('exposes the print-order models through the application model entry point', () => {
    expect(models.Order).toBe(models.PrintOrder);
    expect(models.PrintOrder.modelName).toBe('PrintOrder');
    expect(models.PrintJob.modelName).toBe('PrintJob');
    expect(models.Pricing.modelName).toBe('Pricing');
    expect(models.Settings.modelName).toBe('Settings');
    expect(models.PrintOrder.collection.name).toBe('printorders');
    expect(models.Pricing.collection.name).toBe('pricings');
  });

  it('keeps order statuses aligned with the backend workflow', () => {
    expect(models.PrintOrder.schema.path('paymentStatus').enumValues).toEqual([
      'NOT_SUBMITTED',
      'UPI_PENDING',
      'CASH_PENDING',
      'PAID',
      'CASH_PAID',
      'REJECTED',
    ]);
    expect(models.PrintOrder.schema.path('printStatus').enumValues).toContain('PRINT_FAILED');
  });
});
