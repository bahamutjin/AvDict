// AvDict 화면을 열면 쉬고 있던 확장 프로그램이 바로 서버에 연결한다.
chrome.runtime.sendMessage('wake').catch(() => {});
