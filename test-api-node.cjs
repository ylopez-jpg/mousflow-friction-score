require('dotenv').config();

(async () => {
  const email = process.env.MOUSEFLOW_EMAIL;
  const apiKey = process.env.MOUSEFLOW_API_KEY;
  const basicAuth = 'Basic ' + Buffer.from(`${email}:${apiKey}`).toString('base64');
  
  console.log('Probando login con API...');
  
  try {
    const res = await fetch('https://api-us.mouseflow.com/websites', {
      headers: { 'Authorization': basicAuth, 'Content-Type': 'application/json' }
    });
    console.log('Status:', res.status);
    const data = await res.json();
    console.log('Data:', JSON.stringify(data).substring(0, 500));
  } catch (err) {
    console.error('Error:', err.message);
  }
  
  // Intentar login POST
  console.log('\nProbando POST login...');
  try {
    const res2 = await fetch('https://app.mouseflow.com/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: apiKey })
    });
    console.log('Status:', res2.status);
    const text = await res2.text();
    console.log('Response:', text.substring(0, 500));
  } catch (err) {
    console.error('Error:', err.message);
  }
})();
