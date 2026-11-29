import { expect, test } from '@playwright/test';

test('keeps the selected orders through sorting and filtering and retries only the declined change', async ({
  page,
}) => {
  await page.goto('/tanstack-shadcn/');
  await page.getByRole('checkbox', { name: 'Select O-101' }).check();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('checkbox', { name: 'Select this page' }).check();
  await page.getByRole('button', { name: 'Reference' }).click();
  const filter = page.getByRole('searchbox', { name: 'Filter by reference' });
  await filter.fill('North');
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible();
  await page.getByLabel('Next save').selectOption('refusal');
  await page.getByRole('button', { name: 'Edit selected' }).click();
  const form = page.getByRole('dialog', { name: 'Order details' });
  await form.getByLabel('Quantity', { exact: true }).fill('18');
  const save = form.getByRole('button', { name: 'Save', exact: true });
  await save.click();
  await expect(form.getByRole('status')).toContainText(
    'Order O-103 could not be saved',
  );
  await save.click();
  await expect(form).toHaveCount(0);
  const north = page.getByRole('row').filter({ hasText: 'North warehouse' });
  await expect(
    north.getByRole('cell', { name: '18', exact: true }),
  ).toBeVisible();
  await expect(
    north.getByRole('cell', { name: '2', exact: true }),
  ).toBeVisible();
  await filter.fill('Central');
  const central = page.getByRole('row').filter({ hasText: 'Central office' });
  await expect(
    central.getByRole('cell', { name: '18', exact: true }),
  ).toBeVisible();
  await expect(
    central.getByRole('cell', { name: '2', exact: true }),
  ).toBeVisible();
});
