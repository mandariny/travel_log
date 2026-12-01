self.addEventListener('push',event => {
  const data = event.data.json();
  event.waitUntil(self.registration.showNotification(data.title,{tag:data.tag,data:{room:data.room}}));
});
self.addEventListener('notificationclick',event => {
  event.notification.close();
  event.waitUntil(clients.openWindow('/?room='+encodeURIComponent(event.notification.data.room)+'&notices=1'));
});
