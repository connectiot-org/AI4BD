class NeuralNetworkParticles {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        if (!this.canvas) return;
        
        this.ctx = this.canvas.getContext('2d');
        this.particles = [];
        this.mouse = { x: null, y: null, radius: 150 };
        
        this.init();
        this.animate();
        
        window.addEventListener('resize', () => this.resize());
        window.addEventListener('mousemove', (e) => this.mousemove(e));
        window.addEventListener('mouseleave', () => this.mouseleave());
    }
    
    init() {
        this.resize();
        this.particles = [];
        
        // Calculate density based on screen size
        const area = this.canvas.width * this.canvas.height;
        const numberOfParticles = Math.min(Math.floor(area / 12000), 100);
        
        for (let i = 0; i < numberOfParticles; i++) {
            const size = Math.random() * 2 + 1;
            const x = Math.random() * (this.canvas.width - size * 2) + size;
            const y = Math.random() * (this.canvas.height - size * 2) + size;
            const directionX = (Math.random() * 0.4) - 0.2;
            const directionY = (Math.random() * 0.4) - 0.2;
            
            // Choose color: pink, green, or white
            const colors = ['rgba(255, 0, 127, 0.4)', 'rgba(0, 255, 136, 0.4)', 'rgba(255, 255, 255, 0.3)'];
            const color = colors[Math.floor(Math.random() * colors.length)];
            
            this.particles.push({ x, y, directionX, directionY, size, color });
        }
    }
    
    resize() {
        const rect = this.canvas.parentElement.getBoundingClientRect();
        this.canvas.width = rect.width;
        this.canvas.height = rect.height;
    }
    
    mousemove(e) {
        const rect = this.canvas.getBoundingClientRect();
        this.mouse.x = e.clientX - rect.left;
        this.mouse.y = e.clientY - rect.top;
    }
    
    mouseleave() {
        this.mouse.x = null;
        this.mouse.y = null;
    }
    
    drawConnection() {
        for (let a = 0; a < this.particles.length; a++) {
            for (let b = a + 1; b < this.particles.length; b++) {
                const dx = this.particles[a].x - this.particles[b].x;
                const dy = this.particles[a].y - this.particles[b].y;
                const distance = Math.sqrt(dx * dx + dy * dy);
                
                if (distance < 120) {
                    const alpha = (1 - (distance / 120)) * 0.15;
                    this.ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
                    this.ctx.lineWidth = 1;
                    this.ctx.beginPath();
                    this.ctx.moveTo(this.particles[a].x, this.particles[a].y);
                    this.ctx.lineTo(this.particles[b].x, this.particles[b].y);
                    this.ctx.stroke();
                }
            }
            
            // Mouse connection
            if (this.mouse.x !== null && this.mouse.y !== null) {
                const dx = this.particles[a].x - this.mouse.x;
                const dy = this.particles[a].y - this.mouse.y;
                const distance = Math.sqrt(dx * dx + dy * dy);
                
                if (distance < this.mouse.radius) {
                    const alpha = (1 - (distance / this.mouse.radius)) * 0.25;
                    this.ctx.strokeStyle = `rgba(0, 255, 136, ${alpha})`;
                    this.ctx.lineWidth = 1.2;
                    this.ctx.beginPath();
                    this.ctx.moveTo(this.particles[a].x, this.particles[a].y);
                    this.ctx.lineTo(this.mouse.x, this.mouse.y);
                    this.ctx.stroke();
                }
            }
        }
    }
    
    animate() {
        requestAnimationFrame(() => this.animate());
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        
        for (let i = 0; i < this.particles.length; i++) {
            const p = this.particles[i];
            
            // Move particle
            p.x += p.directionX;
            p.y += p.directionY;
            
            // Bounce on boundaries
            if (p.x < 0 || p.x > this.canvas.width) p.directionX = -p.directionX;
            if (p.y < 0 || p.y > this.canvas.height) p.directionY = -p.directionY;
            
            // Draw particle
            this.ctx.fillStyle = p.color;
            this.ctx.beginPath();
            this.ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2, false);
            this.ctx.fill();
        }
        
        this.drawConnection();
    }
}

// Instantiate particles when window loads
window.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('particles-canvas')) {
        new NeuralNetworkParticles('particles-canvas');
    }
});
