import { expect, test } from '@playwright/test';

test('saves selected orders across pages and preserves their references', async ({
  page,
}) => {
  await page.goto('/bootstrap-table-dialog/');
  await page.getByRole('checkbox', { name: 'Select O-101' }).check();
  await page.getByRole('link', { name: 'to page 2' }).click();
  await page.getByRole('checkbox', { name: 'Select O-103' }).check();
  await expect(page.locator('#selection')).toHaveText('2 selected');
  const edit = page.getByRole('button', { name: 'Edit selected' });
  await edit.click();
  const form = page.getByRole('dialog', { name: 'Order details' });
  await form.getByLabel('Quantity', { exact: true }).fill('12');
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(
    page.getByRole('row').filter({ hasText: 'Central office' }),
  ).toContainText('12');
  await page.getByRole('link', { name: 'to page 1' }).click();
  await expect(
    page.getByRole('row').filter({ hasText: 'North warehouse' }),
  ).toContainText('12');
  await expect(
    page.getByRole('checkbox', { name: 'Select O-102' }),
  ).not.toBeChecked();
  await page
    .getByRole('searchbox', { name: 'Search' })
    .pressSequentially('Harbor');
  await expect(page.getByRole('cell', { name: 'North warehouse' })).toHaveCount(
    0,
  );
  await expect(
    page
      .getByRole('row')
      .filter({ hasText: 'Harbor delivery' })
      .getByRole('cell', { name: '5', exact: true }),
  ).toBeVisible();
});

test('discards an inline draft on redraw and saves into the selected visible order', async ({
  page,
}) => {
  await page.goto('/bootstrap-table-inline/');
  const check = page.getByRole('checkbox', { name: 'Select O-102' });
  await check.check();
  const edit = page.getByRole('button', { name: 'Edit quantity' });
  await edit.click();
  const quantity = page.getByRole('textbox', { name: 'Quantity' });
  await quantity.fill('19');
  await page.getByRole('columnheader', { name: 'Reference' }).click();
  await expect(quantity).toHaveCount(0);
  const row = page.getByRole('row').filter({ hasText: 'Harbor delivery' });
  await expect(row.getByRole('cell', { name: '5', exact: true })).toBeVisible();
  await edit.click();
  await quantity.fill('8');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(row.getByRole('cell', { name: '8', exact: true })).toBeVisible();
  await expect(edit).toBeFocused();
});
