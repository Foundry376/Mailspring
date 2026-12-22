import { test, expect, ElectronApplication, Page } from '@playwright/test';
import { launchApp, closeApp } from '../helpers';
import fs from 'fs';
import path from 'path';

let electronApp: ElectronApplication;
let mainWindow: Page;
let configDir: string;

test.beforeAll(async () => {
  ({ electronApp, mainWindow, configDir } = await launchApp());

  // Open preferences
  await mainWindow.locator('#sheet-container').click();
  await mainWindow.keyboard.press('Meta+,');
  await expect(mainWindow.locator('.preferences-wrap')).toBeVisible({ timeout: 5_000 });
});

test.afterAll(async () => {
  await closeApp(electronApp, configDir);
});

/** Read the test config.json and return the parsed '*' block */
function readConfig(): any {
  const configPath = path.join(configDir, 'config.json');
  return JSON.parse(fs.readFileSync(configPath, 'utf-8'))['*'];
}

async function openPreferencesTab(name: string) {
  await mainWindow.locator(`.preferences-sidebar .item:has-text("${name}")`).click();
  await mainWindow.waitForTimeout(500);
}

// --- Signatures ---

test('creating a signature persists it to config.json', async () => {
  await openPreferencesTab('Signatures');

  const sigContainer = mainWindow.locator('.preferences-signatures-container');
  await expect(sigContainer).toBeVisible({ timeout: 3_000 });
  await sigContainer.locator('.settings-add-row:has-text("Add Signature")').click();

  // A new signature's page opens, and nothing is saved until its first change.
  const titleInput = sigContainer.getByLabel('Signature Name');
  await expect(titleInput).toBeVisible({ timeout: 3_000 });
  await titleInput.fill('Test Signature From Playwright');
  await titleInput.press('Enter');

  const nameField = sigContainer.locator('input#name');
  await nameField.fill('Jane Doe');

  await expect
    .poll(() => {
      const sigs = Object.values(readConfig().signatures || {}) as any[];
      return sigs.find((s) => s.title === 'Test Signature From Playwright')?.data?.name;
    })
    .toBe('Jane Doe');

  const sigs = Object.values(readConfig().signatures) as any[];
  const testSig = sigs.find((s) => s.title === 'Test Signature From Playwright');
  expect(testSig.body).toContain('Jane Doe');
});

// --- Templates ---

test('creating a template persists it as an HTML file and renaming updates the file', async () => {
  await openPreferencesTab('Templates');

  const templatesContainer = mainWindow.locator('.preferences-templates-container');
  await expect(templatesContainer).toBeVisible({ timeout: 3_000 });
  await templatesContainer.locator('.settings-add-row:has-text("Add Template")').click();

  // Naming the new template is its first change, which creates its file.
  const nameInput = templatesContainer.getByLabel('Name', { exact: true });
  await expect(nameInput).toBeVisible({ timeout: 3_000 });
  await nameInput.fill('Draft Template');
  await nameInput.press('Enter');

  const templatesDir = path.join(configDir, 'templates');
  const draftPath = path.join(templatesDir, 'Draft Template.html');
  await expect.poll(() => fs.existsSync(draftPath)).toBe(true);
  expect(fs.readFileSync(draftPath, 'utf-8').length).toBeGreaterThan(0);

  await nameInput.fill('My Test Template');
  await nameInput.press('Enter');

  const renamedPath = path.join(templatesDir, 'My Test Template.html');
  await expect.poll(() => fs.existsSync(renamedPath)).toBe(true);
  expect(fs.existsSync(draftPath)).toBe(false);

  // Choosing Templates in the sidebar again goes back to the list.
  await openPreferencesTab('Templates');
  await expect(
    templatesContainer.locator('.settings-link-row:has-text("My Test Template")')
  ).toBeVisible({ timeout: 3_000 });
});

test("a template's subject line is saved into the template file", async () => {
  await openPreferencesTab('Templates');

  const templatesContainer = mainWindow.locator('.preferences-templates-container');
  await templatesContainer.locator('.settings-link-row:has-text("My Test Template")').click();

  const subjectInput = templatesContainer.getByLabel('Subject', { exact: true });
  await expect(subjectInput).toBeVisible({ timeout: 3_000 });
  await subjectInput.fill('Following up on our call');
  await subjectInput.press('Enter');

  const templatePath = path.join(configDir, 'templates', 'My Test Template.html');
  await expect
    .poll(() => fs.readFileSync(templatePath, 'utf-8'))
    .toContain('<meta name="subject" content="Following up on our call"/>');
});

// --- Mail Rules ---

test('creating a mail rule persists it to localStorage', async () => {
  await openPreferencesTab('Mail Rules');

  const rulesContainer = mainWindow.locator('.container-mail-rules');
  await expect(rulesContainer).toBeVisible({ timeout: 3_000 });
  await rulesContainer.locator('.settings-add-row:has-text("Add Rule")').first().click();

  // A new rule's page opens; its first change saves it as "Untitled Rule".
  const conditionInput = rulesContainer.locator('.scenario-editor-fields input.text-field').first();
  await expect(conditionInput).toBeVisible({ timeout: 3_000 });
  await conditionInput.fill('test@example.com');

  const readRules = () =>
    mainWindow.evaluate(() => JSON.parse(window.localStorage.getItem('MailRules-V2') || '[]'));

  // The store saves on a 1s debounce.
  await expect
    .poll(async () => (await readRules()).find((r: any) => r.name === 'Untitled Rule'), {
      timeout: 5_000,
    })
    .toBeDefined();

  const newRule = (await readRules()).find((r: any) => r.name === 'Untitled Rule');
  expect(newRule.conditions[0].value).toBe('test@example.com');
  expect(newRule.actions.length).toBeGreaterThan(0);
});
