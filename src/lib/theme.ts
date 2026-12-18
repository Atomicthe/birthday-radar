export const THEME_KEY = "br:theme";

/** 放在 <head>：在畫面出現前套用深色，避免閃一下白（伺服器端元件要用，所以不放在 client 檔案裡） */
export const THEME_SCRIPT = `(function(){try{var m=localStorage.getItem("${THEME_KEY}")||"system";var d=m==="dark"||(m==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);if(d)document.documentElement.classList.add("dark")}catch(e){}})()`;
