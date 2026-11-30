const jwt = require('jsonwebtoken');
const token = jwt.sign({ id: 'cmsc1rcx800021402tp58z5rf', role: 'admin' }, 'garage_management_system_2026_secret_key');
const http = require('http');

const boundary = '----WebKitFormBoundary7MA4YWxkTrZu0gW';
let body = '';
body += '--' + boundary + '\r\n';
body += 'Content-Disposition: form-data; name="file"; filename="test.jpg"\r\n';
body += 'Content-Type: image/jpeg\r\n\r\n';
body += 'fakeimagecontent\r\n';
body += '--' + boundary + '--\r\n';

const req = http.request({
  hostname: '127.0.0.1',
  port: 5000,
  path: '/api/messages/upload',
  method: 'POST',
  headers: {
    'Authorization': 'Bearer ' + token,
    'Content-Type': 'multipart/form-data; boundary=' + boundary,
    'Content-Length': Buffer.byteLength(body)
  }
}, res => {
  let d = '';
  res.on('data', c => d += c);
  res.on('end', () => console.log('STATUS:', res.statusCode, 'RESP:', d));
});
req.on('error', console.error);
req.write(body);
req.end();
