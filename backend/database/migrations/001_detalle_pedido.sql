USE abastocontrol;

-- Agrega el detalle de productos a los pedidos existentes sin modificar pedidos anteriores.
CREATE TABLE IF NOT EXISTS detalle_pedido (
  pedido_id INT NOT NULL,
  producto_id INT NOT NULL,
  codigo_producto VARCHAR(30) NOT NULL,
  nombre_producto VARCHAR(120) NOT NULL,
  cantidad INT NOT NULL CHECK (cantidad > 0),
  precio_unitario DECIMAL(10,2) NOT NULL CHECK (precio_unitario > 0),
  PRIMARY KEY (pedido_id, producto_id),
  CONSTRAINT fk_dp_pedido FOREIGN KEY (pedido_id) REFERENCES pedido(id),
  CONSTRAINT fk_dp_producto FOREIGN KEY (producto_id) REFERENCES producto(id)
);
