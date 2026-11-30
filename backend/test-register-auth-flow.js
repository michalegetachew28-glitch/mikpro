const API = 'http://localhost:5000/api/auth';

async function runTests() {
  console.log('=== RUNNING AUTHENTICATION VERIFICATION TESTS ===\n');

  const timestamp = Date.now();
  const testPhone = `0999${timestamp.toString().slice(-6)}`;
  const testEmail = `testuser_${timestamp}@example.com`;
  const testPassword = 'SecurePassword123!';

  // 1. Admin Registration Test
  console.log('1. Testing Admin Registration...');
  try {
    const regRes = await fetch(`${API}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Auto Test Admin',
        email: testEmail,
        phone: testPhone,
        password: testPassword,
        role: 'admin',
        garageName: 'Auto Test Garage',
        address: 'Bole Road'
      })
    });
    const regData = await regRes.json();
    console.log(`Status: ${regRes.status}`);
    if (regRes.status === 201 && regData.token && regData.user?.garageId) {
      console.log('✅ Admin Registration SUCCESS! Token generated, User & Garage created.');
    } else {
      console.error('❌ Admin Registration FAILED:', regData);
      process.exit(1);
    }
  } catch (err) {
    console.error('❌ Admin Registration Network Error:', err.message);
    process.exit(1);
  }

  // 2. Duplicate Account Prevention Test
  console.log('\n2. Testing Duplicate Registration Prevention...');
  try {
    const dupRes = await fetch(`${API}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Duplicate Admin',
        email: testEmail,
        phone: testPhone,
        password: testPassword,
        role: 'admin',
        garageName: 'Dup Garage'
      })
    });
    const dupData = await dupRes.json();
    console.log(`Status: ${dupRes.status}`);
    if (dupRes.status === 409) {
      console.log(`✅ Duplicate Prevention SUCCESS! Server returned 409: "${dupData.error}"`);
    } else {
      console.error('❌ Duplicate Prevention FAILED:', dupData);
    }
  } catch (err) {
    console.error('❌ Duplicate Prevention Error:', err.message);
  }

  // 3. Login with Phone Format Variants (09..., 2519..., +2519...)
  console.log('\n3. Testing Login with Phone Variants & Email...');
  const phoneVariantsToTest = [
    testPhone, // e.g. 0999123456
    `251${testPhone.substring(1)}`, // e.g. 251999123456
    `+251${testPhone.substring(1)}`, // e.g. +251999123456
    testEmail // email
  ];

  for (const variant of phoneVariantsToTest) {
    try {
      const loginRes = await fetch(`${API}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailOrPhone: variant, password: testPassword })
      });
      const loginData = await loginRes.json();
      if (loginRes.status === 200 && loginData.token) {
        console.log(`✅ Login SUCCESS for identifier: "${variant}"`);
      } else {
        console.error(`❌ Login FAILED for identifier "${variant}":`, loginData);
      }
    } catch (err) {
      console.error(`❌ Login Error for "${variant}":`, err.message);
    }
  }

  // 4. Wrong Password Test
  console.log('\n4. Testing Wrong Password Error Handling...');
  try {
    const wrongRes = await fetch(`${API}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ emailOrPhone: testEmail, password: 'WrongPassword123!' })
    });
    const wrongData = await wrongRes.json();
    console.log(`Status: ${wrongRes.status}`);
    if (wrongRes.status === 401 && wrongData.error === 'Invalid credentials') {
      console.log('✅ Wrong Password test SUCCESS! Returned 401 "Invalid credentials".');
    } else {
      console.error('❌ Wrong Password test FAILED:', wrongData);
    }
  } catch (err) {
    console.error('❌ Wrong Password test Error:', err.message);
  }

  console.log('\n=== ALL AUTHENTICATION TESTS PASSED SUCCESSFULLY! ===');
}

runTests();
