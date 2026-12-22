import { test, expect, type Page } from '@playwright/test'

async function login(page: Page,role: string) {
  await page.goto('http://127.0.0.1:5174/signin?role='+role)
  await page.getByRole('button',{name:/Use demo details/}).click()
  await page.getByRole('button',{name:'Sign in',exact:true}).click()
  await expect(page.getByText('Mock mode · Signed in')).toBeVisible()
}

async function widths(page: Page) {
  await expect(page.locator('h1').first()).toHaveCSS('font-family', /Manrope/)
  for(const width of [1280,1024,768,390,320]) {
    await page.setViewportSize({width,height:850})
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
}

test('portal landing opens public sign in',async ({page})=>{
  await page.goto('http://127.0.0.1:5173')
  await expect(page.getByRole('heading',{level:1})).toContainText('One medical history')
  await widths(page)
  await page.getByRole('link',{name:/Sign in or create account/}).click()
  await expect(page).toHaveURL('http://127.0.0.1:5173/signin')
})

test('hospital approval and restricted main admin route',async ({page})=>{
  await login(page,'hospital_admin')
  await page.getByRole('link',{name:'Doctor affiliations'}).click()
  const row = page.getByRole('row').filter({hasText:'Dr. Noor Aziz'})
  await row.getByRole('button',{name:'Review'}).click()
  await page.getByRole('button',{name:'Approve',exact:true}).click()
  await expect(row).toContainText('Approved')
  await widths(page)
  await page.goto('http://127.0.0.1:5174/admin/audit')
  await expect(page.getByText('403 · Access denied')).toBeVisible()
})

test('mock emergency and audit integrity demonstration',async ({page})=>{
  await login(page,'main_admin')
  await page.getByRole('link',{name:'Audit and emergency review'}).click()
  await page.getByText('Demo tools').click()
  await expect(page.getByText('Log Verified')).toHaveCount(2)
  await page.getByRole('button',{name:'Test Log Integrity'}).click()
  await expect(page.getByText(/Log Integrity Failed/)).toBeVisible()
  await page.getByRole('button',{name:'Reset',exact:true}).click()
  await expect(page.getByText('Log Verified')).toHaveCount(2)
  await page.getByRole('button',{name:'Simulate emergency alert'}).click()
  await expect(page.getByText(/Emergency access opened by Dr/)).toBeVisible()
  await widths(page)
})

test('verification queue approves a fictional licence',async({page})=>{
  await login(page,'main_admin')
  await page.getByRole('link',{name:'Verification queue'}).click()
  const row=page.getByRole('row').filter({hasText:'Dr. Adeel Abbas'})
  await row.getByRole('button',{name:'Review'}).click()
  await page.getByRole('button',{name:'Approve',exact:true}).click()
  await expect(row).toContainText('Approved')
  await widths(page)
})

test('main admin sees masked emergency metadata and cannot enter hospital routes',async({page})=>{
  await login(page,'main_admin')
  await page.getByRole('link',{name:'Audit and emergency review'}).click()
  await page.getByRole('button',{name:'Review',exact:true}).first().click()
  const dialog=page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('0042')
  await expect(dialog).not.toContainText(/Amina Yusuf|CL-DEMO-0042|penicillin|stated reason|unconscious|critical trauma/i)
  await page.goto('http://127.0.0.1:5174/hospital/affiliations')
  await expect(page.getByText('403 · Access denied')).toBeVisible()
})

test('mobile admin switching clears the previous session',async({page})=>{
  await page.setViewportSize({width:360,height:760})
  await login(page,'hospital_admin')
  const trigger=page.getByRole('button',{name:'Switch access'})
  await trigger.click()
  await page.keyboard.press('Escape')
  await expect(trigger).toHaveAttribute('aria-expanded','false')
  await trigger.click()
  await page.getByRole('button',{name:/CareLink Admin/}).click()
  await expect(page).toHaveURL(/signin\?role=main_admin/)
  await page.goto('http://127.0.0.1:5174/hospital/schedules')
  await expect(page).toHaveURL(/signin\?role=hospital_admin/)
})

test('private clinic approval leaves the review queue read-only',async({page})=>{
  await login(page,'main_admin')
  await page.getByRole('link',{name:'Verification queue'}).click()
  await page.getByRole('tab',{name:/Private clinics/}).click()
  const row=page.getByRole('row').filter({hasText:'Park Avenue Clinic'})
  await row.getByRole('button',{name:'Review'}).click()
  await page.getByRole('button',{name:'Approve',exact:true}).click()
  await expect(row).toContainText('Approved')
  await expect(row.getByRole('button',{name:'Review'})).toHaveCount(0)
  await widths(page)
})

test('Portal screens stay guarded and separate from administration',async({page})=>{
  const portal='http://127.0.0.1:5173'
  for (const role of ['doctor','patient']) {
    await page.goto(portal+'/signup/'+role)
    if (role === 'patient') await expect(page.getByRole('heading',{name:'Create your patient account'})).toBeVisible()
    else await expect(page.getByRole('heading',{name:'Doctor registration'})).toBeVisible()
  }
  await page.goto(portal+'/app/doctor/patients/fictional')
  await expect(page).toHaveURL(/signin\?role=doctor/)
  await page.getByRole('button',{name:/Use demo details/}).click()
  await page.getByRole('button',{name:'Sign in',exact:true}).click()
  await expect(page).toHaveURL(portal+'/app/doctor')
  for (const path of ['schedule','patients','patients/fictional','emergency','profile','clinic']) {
    await page.goto(portal+'/app/doctor/'+path)
    await expect(page.getByRole('navigation',{name:'Doctor workspace'})).toBeVisible()
    await expect(page.getByRole('button',{name:'City General'})).toBeVisible()
  }
  for (const path of ['/lab','/app/patient','/app/patient/appointments','/app/book']) {
    await page.goto(portal+path)
    await expect(page.getByText('403 · Access denied')).toBeVisible()
  }
  await page.goto('http://127.0.0.1:5174/signup/doctor')
  await expect(page.getByRole('heading',{name:'Doctor registration'})).toHaveCount(0)
  await expect(page.getByRole('heading')).toBeVisible()
})

test('hospital creates, edits and removes a future slot through C', async ({page})=>{
  await login(page,'hospital_admin')
  await page.getByRole('link',{name:'Schedules and bookings'}).click()
  const day = new Date(Date.now()+21*86400000).toISOString().slice(0,10)
  await page.getByRole('button',{name:'Create slot',exact:true}).click()
  await page.getByLabel('Starts (Karachi)').fill(day+'T11:00')
  await page.getByLabel('Ends (Karachi)').fill(day+'T11:30')
  await page.getByRole('button',{name:'Confirm create slot'}).click()
  const date = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Karachi'}).format(new Date(day))
  await page.getByRole('button',{name:new RegExp('Edit .*'+date+'.*11:30')}).click()
  await page.getByLabel('Ends (Karachi)').fill(day+'T11:45')
  await page.getByRole('button',{name:'Confirm edit slot'}).click()
  const remove = page.getByRole('button',{name:new RegExp('Delete .*'+date+'.*11:45')})
  await expect(remove).toBeVisible()
  await widths(page)
  await remove.click()
  await page.getByRole('button',{name:'Confirm delete slot'}).click()
  await expect(remove).toHaveCount(0)
})

test('mobile schedule navigation supports Escape and keyboard focus',async({page})=>{
  await page.setViewportSize({width:320,height:700})
  await login(page,'hospital_admin')
  await expect(page.locator('h1').first()).toHaveCSS('font-family', /Manrope/)
  const menu=page.getByRole('button',{name:'Open menu'})
  await menu.press('Enter')
  const schedule=page.getByRole('link',{name:'Schedules and bookings'})
  await schedule.press('Escape')
  await expect(menu).toBeFocused()
  await menu.press('Enter')
  await schedule.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  await expect(page.getByRole('heading',{name:'Schedules and bookings'})).toBeVisible()
  await expect(page.getByText('No bookings at this hospital.')).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('Main Admin mobile menu returns focus on dismissal and navigation', async ({page}) => {
  await page.setViewportSize({width:320,height:700})
  await login(page,'main_admin')
  await expect(page.locator('h1').first()).toHaveCSS('font-family', /Manrope/)
  const menu = page.getByRole('button',{name:'Open menu'})
  const audit = page.getByRole('link',{name:'Audit and emergency review'})
  await menu.press('Enter')
  await audit.press('Escape')
  await expect(menu).toBeFocused()
  await expect(menu).toHaveAttribute('aria-expanded','false')
  await menu.press('Enter')
  await audit.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  await expect(menu).toHaveAttribute('aria-expanded','false')
  await expect(page).toHaveURL(/\/admin\/audit$/)
})
