// Handle only image paste events focused inside this control.
export default function ({parentElement, setTriggerValue, data}) {
    const target = parentElement.querySelector("input");
    const message = parentElement.querySelector("[role=status]");
    let reading = false;
    let active = true;

    function encode(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(",", 2)[1]);
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    async function paste(event) {
        event.preventDefault();
        if (reading) return;
        const files = Array.from(event.clipboardData?.files ?? [])
            .filter(file => file.type.startsWith("image/"));
        if (!files.length) {
            message.textContent = "剪贴板没有图像。请使用截图工具复制图片，或使用文件上传。";
            return;
        }
        if (files.some(file => file.size > data.limit) ||
            files.reduce((total, file) => total + file.size, 0) > data.limit) {
            message.textContent = "每次粘贴合计最多 10 MB，可分次粘贴或使用文件上传。";
            return;
        }
        reading = true;
        message.textContent = "正在读取截图…";
        try {
            const images = await Promise.all(files.map(encode));
            if (active) {
                message.textContent = "";
                setTriggerValue("images", {id: crypto.randomUUID(), images});
            }
        } catch {
            if (active) message.textContent = "未能读取图像，请再粘贴一次或使用文件上传。";
        } finally {
            reading = false;
        }
    }

    target.addEventListener("paste", paste);
    return () => {
        active = false;
        target.removeEventListener("paste", paste);
    };
}
