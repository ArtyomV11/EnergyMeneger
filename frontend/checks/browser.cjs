// Запускается в CI с одноразовой базой, подготовленной Bootstrap.
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

async function checkRoles() {
  const browser = await chromium.launch({channel: "chrome", headless: true});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));

    async function login(login, password) {
      await page.goto("http://localhost:4200");
      await page.getByLabel("Логин", {exact:true}).fill(login);
      await page.getByLabel("Пароль", {exact:true}).fill(password);
      await page.getByRole("button", {name:"Войти",exact:true}).click();
      await page.getByText("Токарный станок", {exact:true}).waitFor();
    }
    const button = name => page.getByRole("button", {name,exact:true});
    const link = name => page.getByRole("navigation").getByRole("link", {name,exact:true});

    await login("owner", process.env.Bootstrap__Password);
    await button("Карточки").click();
    await page.getByLabel("Поиск").fill("Токарный");
    assert.equal(await page.locator(".cards article").count(), 1);
    await page.getByLabel("Поиск").fill("");
    await button("Таблица").click();
    await button("+ Добавить").click();
    await page.getByLabel("Название", {exact:true}).fill("Контрольный станок");
    await button("Сохранить").click();
    const row = page.getByRole("row").filter({hasText:"Контрольный станок"});
    await row.getByRole("button",{name:"Включить",exact:true}).click();
    await row.getByText("Включено", {exact:true}).waitFor();
    await row.getByRole("button",{name:"Выключить",exact:true}).click();
    await row.getByText("Выключено", {exact:true}).waitFor();
    await link("Отчёты").click();
    await button("Сформировать отчёт").click();
    await page.getByRole("heading",{name:"Статистика",exact:true}).waitFor();
    await link("Журнал").click();
    await page.locator("tbody tr").filter({hasText:"Контрольный станок"}).first().waitFor();
    await button("Выйти").click();

    await login("foreman3", process.env.Bootstrap__ForemanPassword);
    assert.ok(await button("Включить").count() > 0);
    assert.equal(await link("Журнал").count(), 0);
    await button("Выйти").click();

    await login("worker3", process.env.Bootstrap__WorkerPassword);
    assert.equal(await button("Включить").count(), 0);
    await page.goto("http://localhost:4200/users");
    await page.waitForURL("**/equipment");
    await page.getByText("Токарный станок",{exact:true}).waitFor();
    assert.deepEqual(errors, []);
    console.log("Проверены три роли, оборудование, отчёт, журнал и защита маршрута.");
  } finally { await browser.close(); }
}
checkRoles().catch(e => { console.error(e); process.exitCode = 1; });
