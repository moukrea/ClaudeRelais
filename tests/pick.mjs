export async function pick(root, id, label) {
  await root.locator('#' + id + '-trigger').click();
  await root.getByRole('listbox').getByRole('option', { name: label, exact: true }).click();
}
